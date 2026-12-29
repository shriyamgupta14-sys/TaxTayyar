-- ════════════════════════════════════════════════════════════════
-- TaxTayyar — Supabase schema
-- Supabase Dashboard → SQL Editor → New query → ye poori file paste → Run
-- Safe to run again (idempotent).
-- ════════════════════════════════════════════════════════════════

-- 1. Profiles: ek row har user ke liye. Signup par 30-din ka trial apne aap.
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text,
  plan          text not null default 'trial',
  trial_ends_at timestamptz not null default (now() + interval '30 days'),
  paid_until    timestamptz,
  gstins        text[] not null default '{}',
  created_at    timestamptz not null default now()
);

-- 2. Payments: har successful Razorpay payment ek baar hi count ho (unique payment id).
create table if not exists public.payments (
  id                   bigint generated always as identity primary key,
  user_id              uuid not null references auth.users (id) on delete cascade,
  plan                 text not null,
  amount               integer not null, -- paise
  razorpay_order_id    text not null,
  razorpay_payment_id  text not null unique,
  created_at           timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments (user_id);

-- 3. Usage log: kaun kab convert kar raha hai (analytics ke liye).
create table if not exists public.usage_logs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  gstin      text not null,
  period     text,
  platforms  text[] default '{}',
  rows       integer,
  created_at timestamptz not null default now()
);
create index if not exists usage_logs_user_idx on public.usage_logs (user_id, created_at desc);

-- 4. Row Level Security: user sirf apna data PADH sakta hai. Likhna sirf server (service role) karta hai.
alter table public.profiles   enable row level security;
alter table public.payments   enable row level security;
alter table public.usage_logs enable row level security;

drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles for select using (auth.uid() = id);

drop policy if exists "own payments read" on public.payments;
create policy "own payments read" on public.payments for select using (auth.uid() = user_id);

drop policy if exists "own usage read" on public.usage_logs;
create policy "own usage read" on public.usage_logs for select using (auth.uid() = user_id);

-- 5. Naya user signup kare to profile + trial banao.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Pehle se bane users (agar koi ho) ke liye profile:
insert into public.profiles (id, email)
select id, email from auth.users
on conflict (id) do nothing;

-- 6. Payment credit: ek transaction me payment save + plan extend. Duplicate par kuch nahi.
create or replace function public.credit_payment(
  p_user uuid, p_plan text, p_days integer, p_amount integer, p_order text, p_payment text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer;
begin
  insert into public.payments (user_id, plan, amount, razorpay_order_id, razorpay_payment_id)
  values (p_user, p_plan, p_amount, p_order, p_payment)
  on conflict (razorpay_payment_id) do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then
    return 'duplicate';
  end if;

  update public.profiles
     set plan = p_plan,
         paid_until = greatest(coalesce(paid_until, now()), now()) + make_interval(days => p_days)
   where id = p_user;
  return 'credited';
end;
$$;

-- Sirf server (service_role) hi ye function chala sake:
revoke all on function public.credit_payment(uuid, text, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.credit_payment(uuid, text, integer, integer, text, text) to service_role;
