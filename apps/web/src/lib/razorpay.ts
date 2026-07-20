import { api } from "./api";

interface Order {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill: { name: string; contact: string };
}
interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
declare global {
  interface Window {
    Razorpay?: new (o: object) => { open(): void };
  }
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = Object.assign(document.createElement("script"), { src: "https://checkout.razorpay.com/v1/checkout.js", onload: ok });
    s.onerror = () => fail(new Error("Could not load the payment page. Check your internet."));
    document.body.appendChild(s);
  });
}

export type PayResult = "paid" | "closed" | { demo: true; amount: number; description: string };

/**
 * Opens Razorpay Checkout (UPI QR, UPI apps, cards) and verifies the payment on our server.
 * Without Razorpay keys the server answers { demo: true } and the caller shows the demo payment.
 */
export async function payForAppointment(appointmentId: number): Promise<PayResult> {
  const order = await api<Order | { demo: true; amount: number; description: string }>("/payments/order", { appointmentId });
  if ("demo" in order) return order;
  await loadCheckout();
  return new Promise((resolve, reject) => {
    new window.Razorpay!({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill,
      theme: { color: "#115e59" },
      handler: (r: RazorpayResponse) => api("/payments/verify", { appointmentId, ...r }).then(() => resolve("paid"), reject),
      modal: { ondismiss: () => resolve("closed") },
    }).open();
  });
}
