import { Router } from "express";
import { z } from "zod";
import { one } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { HOSPITAL } from "../config.js";
import { randomBytes } from "node:crypto";
import { createOrder, paymentsLive, verifyPayment } from "../services/payments.js";

export const paymentRoutes = Router();

// ponytail: paid only via the checkout callback; add a payment.captured webhook if users close the tab before it returns.
paymentRoutes.post("/payments/order", auth("patient"), async (req, res) => {
  const { appointmentId } = z.object({ appointmentId: z.number().int() }).parse(req.body);
  const a = await one<{ id: number; fee: number; paid_at: string | null; token: number; doctor: string; name: string; phone: string }>(
    `select a.id, d.fee, a.paid_at, a.token, u.name as doctor, p.name, p.phone
       from appointments a join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
       join users p on p.id = a.patient_id
      where a.id = $1 and a.patient_id = $2 and a.status in ('booked','checked_in','in_consult')`,
    [appointmentId, req.user!.id],
  );
  if (!a) throw new HttpError(404, "Token not found.");
  if (a.paid_at) throw new HttpError(409, "Already paid.");
  if (!paymentsLive()) return res.json({ demo: true, amount: a.fee * 100, description: `OPD consultation · ${a.doctor} · token ${a.token}` });
  const order = await createOrder(a.fee, `appt-${a.id}`);
  await one("update appointments set razorpay_order_id = $2 where id = $1", [a.id, order.id]);
  res.json({
    keyId: order.keyId,
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    name: HOSPITAL,
    description: `OPD consultation · ${a.doctor} · token ${a.token}`,
    prefill: { name: a.name, contact: a.phone },
  });
});

paymentRoutes.post("/payments/verify", auth("patient"), async (req, res) => {
  const b = z
    .object({
      appointmentId: z.number().int(),
      razorpay_order_id: z.string().min(1),
      razorpay_payment_id: z.string().min(1),
      razorpay_signature: z.string().min(1),
    })
    .parse(req.body);
  // The order must be the one we created for this patient's token, and the signature must be Razorpay's.
  const a = await one<{ razorpay_order_id: string }>("select razorpay_order_id from appointments where id = $1 and patient_id = $2", [
    b.appointmentId,
    req.user!.id,
  ]);
  if (!a || a.razorpay_order_id !== b.razorpay_order_id || !verifyPayment(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) {
    throw new HttpError(400, "Payment could not be verified. If money was deducted, show this at the desk.");
  }
  await one("update appointments set paid_at = coalesce(paid_at, now()), payment_ref = coalesce(payment_ref, $2) where id = $1", [
    b.appointmentId,
    b.razorpay_payment_id,
  ]);
  res.json({ ok: true });
});

/** Demo payment: only when Razorpay is not configured, so it can never bypass real payments. */
paymentRoutes.post("/payments/demo", auth("patient"), async (req, res) => {
  if (paymentsLive()) throw new HttpError(403, "Demo payments are off.");
  const { appointmentId } = z.object({ appointmentId: z.number().int() }).parse(req.body);
  const ref = `DEMO-${randomBytes(4).toString("hex").toUpperCase()}`;
  const r = await one(
    `update appointments set paid_at = now(), payment_ref = $3
      where id = $1 and patient_id = $2 and paid_at is null and status in ('booked','checked_in','in_consult') returning id`,
    [appointmentId, req.user!.id, ref],
  );
  if (!r) throw new HttpError(409, "Already paid.");
  res.json({ ref });
});

/** Cash or desk UPI: reception marks the token paid. */
paymentRoutes.post("/appointments/:id/paid-cash", auth("reception"), async (req, res) => {
  const r = await one("update appointments set paid_at = now(), payment_ref = 'cash' where id = $1 and paid_at is null returning id", [
    Number(req.params.id),
  ]);
  if (!r) throw new HttpError(409, "Already paid.");
  res.json({ ok: true });
});
