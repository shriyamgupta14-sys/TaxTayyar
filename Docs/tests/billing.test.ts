import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { accessStatus, PLANS, TRIAL_GSTINS, type ProfileRow } from "@/lib/plans";

beforeAll(() => {
  process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = "rzp_test_x";
  process.env.RAZORPAY_KEY_SECRET = "secret123";
  process.env.RAZORPAY_WEBHOOK_SECRET = "whsec";
});

describe("Razorpay signatures", async () => {
  const rz = await import("@/lib/server/razorpay");
  it("accepts a correct checkout signature and rejects a tampered one", () => {
    const sig = crypto.createHmac("sha256", "secret123").update("order_1|pay_1").digest("hex");
    expect(rz.verifyPaymentSignature("order_1", "pay_1", sig)).toBe(true);
    expect(rz.verifyPaymentSignature("order_1", "pay_2", sig)).toBe(false);
    expect(rz.verifyPaymentSignature("order_1", "pay_1", "short")).toBe(false);
  });
  it("verifies webhook body signature", () => {
    const body = JSON.stringify({ event: "payment.captured" });
    const sig = crypto.createHmac("sha256", "whsec").update(body).digest("hex");
    expect(rz.verifyWebhookSignature(body, sig)).toBe(true);
    expect(rz.verifyWebhookSignature(body + " ", sig)).toBe(false);
  });
  it("credits via the atomic SQL function and refuses wrong amounts", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "credited", error: null });
    const db = { rpc } as never;
    const order = { id: "order_1", amount: PLANS.pro.price * 100, currency: "INR", status: "paid", notes: { user_id: "u1", plan: "pro" } };
    await expect(rz.creditPayment(db, order, "pay_1")).resolves.toBe("credited");
    expect(rpc).toHaveBeenCalledWith("credit_payment", { p_user: "u1", p_plan: "pro", p_days: 30, p_amount: 49900, p_order: "order_1", p_payment: "pay_1" });
    await expect(rz.creditPayment(db, { ...order, amount: 100 }, "pay_2")).rejects.toThrow(/Amount/);
    rpc.mockResolvedValueOnce({ data: "duplicate", error: null });
    await expect(rz.creditPayment(db, order, "pay_1")).resolves.toBe("duplicate");
  });
});

describe("access status", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  const base: ProfileRow = { id: "u", email: "a@b.c", plan: "trial", trial_ends_at: "2026-12-30T00:00:00Z", paid_until: null, gstins: [] };
  it("trial", () => {
    expect(accessStatus(base, now)).toMatchObject({ active: true, kind: "trial", daysLeft: 12, gstinLimit: TRIAL_GSTINS });
  });
  it("paid beats trial", () => {
    expect(accessStatus({ ...base, plan: "starter", paid_until: "2027-01-10T00:00:00Z" }, now)).toMatchObject({ kind: "paid", gstinLimit: 1, planName: "Starter" });
  });
  it("expired", () => {
    expect(accessStatus({ ...base, trial_ends_at: "2026-12-01T00:00:00Z", paid_until: "2026-12-10T00:00:00Z" }, now)).toMatchObject({ active: false, kind: "expired" });
  });
});