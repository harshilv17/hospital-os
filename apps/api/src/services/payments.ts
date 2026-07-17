import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "../middleware/error.js";

/** Real Razorpay when keys are set; otherwise the app runs a labelled demo payment. */
export const paymentsLive = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

const keys = () => {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new HttpError(503, "Online payment is not set up yet. Please pay at the desk.");
  return { id, secret };
};

/** Razorpay order for the consultation fee. Amount in rupees. */
export async function createOrder(rupees: number, receipt: string) {
  const { id, secret } = keys();
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: rupees * 100, currency: "INR", receipt }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error("razorpay", res.status, await res.text().catch(() => ""));
    throw new HttpError(502, "Payment service is busy. Try again or pay at the desk.");
  }
  const order = (await res.json()) as { id: string; amount: number; currency: string };
  return { ...order, keyId: id };
}

/**
 * Razorpay signs order_id|payment_id with the key secret. Without this check anyone
 * could post a made-up payment id and mark their token paid.
 */
export function validSignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyPayment(orderId: string, paymentId: string, signature: string): boolean {
  return validSignature(orderId, paymentId, signature, keys().secret);
}
