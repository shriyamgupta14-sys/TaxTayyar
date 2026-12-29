# Architecture

## High level

```
                         ┌──────────────────────── Browser (seller) ────────────────────────┐
  Amazon MTR (CSV/ZIP)   │                                                                   │
  Flipkart Sales (XLSX)──┼─► read.ts ──► parsers.ts ──► Txn[] ──► build.ts ──► GSTR-1 JSON ──┼─► download .json
  Meesho GST (ZIP)       │   SheetJS     detect +        (one       group by     excel.ts ───┼─► download .xlsx
  Generic CSV            │   + fflate    map columns     row each)  table rules              │
                         │                                                                   │
                         │   Download click ──► POST /api/access {gstin, fp}  (Bearer JWT)    │
                         └─────────────────────────────────┬─────────────────────────────────┘
                                                           │
                    ┌──────────── Vercel (Next.js API routes, Node runtime) ────────────┐
                    │ /api/access          trial/plan active? GSTIN limit? log usage     │
                    │ /api/razorpay/order  create ₹299/₹499 order (notes: user, plan)    │
                    │ /api/razorpay/verify HMAC(order|payment) → credit_payment()        │
                    │ /api/razorpay/webhook HMAC(body) → credit_payment() (backup path)  │
                    └───────────────┬───────────────────────────────┬───────────────────┘
                                    │ service role                  │ Basic auth
                         ┌──────────▼──────────┐          ┌─────────▼─────────┐
                         │ Supabase (Postgres) │          │     Razorpay      │
                         │ auth.users          │          │ orders, payments  │
                         │ profiles (trial,    │          └───────────────────┘
                         │   paid_until,gstins)│
                         │ payments (unique id)│
                         │ usage_logs          │
                         └─────────────────────┘
```

**Why client-side conversion:** seller ki sales file (customer pincodes, order IDs) server par nahi jaati → privacy pitch, aur Vercel ki function limits (4.5 MB body, 10s) ka jhanjhat nahi. Server cost lagbhag zero.

## Conversion pipeline

1. **read.ts** — ZIP ho to `fflate` se khol kar andar ki CSV/XLSX. CSV ko string ki tarah padhte hain (taaki `03-04-2025` US date na ban jaye). XLSX `cellDates` ke saath.
2. **parsers.ts**
   - Header row pehli 30 rows me dhoondhte hain (kai reports upar title rows rakhti hain).
   - Headers normalise: `"Customer's Delivery State"` → `customersdeliverystate`.
   - `SIGNATURES` se platform pehchaan. Unknown sheets (Help, Cash Back) ignore + UI me dikhate hain.
   - Har row → `Txn` (signed values: sale +, return −). Tax: report ke amounts use karte hain; na hon to rate × taxable. Rate na ho to tax/taxable se nearest GST slab.
3. **build.ts** (ek GSTIN + ek period)
   - Doosre GSTIN ki rows bahar (multi-state FBA sellers).
   - POS ≠ seller state → IGST, warna CGST/SGST (total ko round karke aadha-aadha).
   - Buyer GSTIN hai → B2B (invoice) / CDNR (credit). Nahi → inter-state invoice > ₹1 lakh → B2CL, baaki B2CS (POS + rate, returns net).
   - HSN: B2B aur B2C alag, `hsn_sc` + rate wise. `99xx` (services) → UQC `NA`, qty 0.
   - Docs: document number ko prefix + running number me tod kar series (from/to/count).
   - Table 14: platform-wise net, user ke diye ECO GSTIN ke saath.
   - Har check `Issue` (error / warning / info) ke roop me UI me.

## GSTR-1 JSON mapping

| Table | JSON key | Source rows |
|---|---|---|
| 4A | `b2b[].inv[]` | invoice, buyer GSTIN valid |
| 5 | `b2cl[].inv[]` | invoice, no GSTIN, inter-state, invoice value > ₹1,00,000 |
| 7 | `b2cs[]` (`typ: "OE"`) | baaki sab B2C, credits ke saath net |
| 9B | `cdnr[].nt[]` (`ntty: "C"`) | credit, buyer GSTIN valid |
| 12 | `hsn.hsn_b2b[]`, `hsn.hsn_b2c[]` | sab rows, HSN + rate |
| 13 | `doc_issue.doc_det[]` (1 = invoices, 5 = credit notes) | doc numbers |
| 14 | `supeco.clttx[]` | per marketplace |

Top level: `gstin`, `fp` (MMYYYY), `version: "GST3.2.2"`, `hash: "hash"`. Dates `dd-mm-yyyy`. Amounts 2 decimals.

## Billing model

- Signup → Postgres trigger profile banata hai: `trial_ends_at = now() + 30 days`.
- Active = `paid_until > now()` ya `trial_ends_at > now()`.
- GSTIN limit: trial 5, Starter 1, Pro 5. Pehli download par GSTIN account se judta hai (`profiles.gstins`).
- Payment: order notes me `user_id` + `plan`. Verify route aur webhook dono `credit_payment()` SQL function call karte hain — ye ek transaction me payment insert (unique `razorpay_payment_id`) + `paid_until = greatest(paid_until, now()) + 30 days` karta hai. Dono raste chalein to bhi plan ek hi baar badhta hai.
- RLS: user sirf apni rows **padh** sakta hai. Likhna sirf service role (server) se.

## Security checklist

- Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) sirf server env me; `server-only` import se client bundle me nahi ja sakte.
- Signatures `crypto.timingSafeEqual` se compare.
- Order amount plan price se match kiya jaata hai (koi ₹1 ka order bana kar plan nahi le sakta).
- Verify route check karta hai ki order usi user ka hai.
- Security headers `next.config.mjs` me.

## Tests

`npm test` — 28 tests: date/state/rate parsing, har platform ka parser, B2B/B2CS/B2CL/CDNR/HSN/Docs/Table 14 numbers, HSN total = B2B + B2CS total, Excel sheets, Razorpay signatures, idempotent credit, trial/paid/expired status.
