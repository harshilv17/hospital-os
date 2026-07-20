"use client";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "./ui";

/** Shown when Razorpay keys are not set: simulates a successful UPI payment, clearly labelled. */
export function DemoPayment({
  appointmentId,
  amount,
  description,
  onDone,
}: {
  appointmentId: number;
  amount: number;
  description: string;
  onDone: () => void;
}) {
  const [ref, setRef] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      api<{ ref: string }>("/payments/demo", { appointmentId }).then((r) => setRef(r.ref), (e) => setError(e.message));
    }, 1800);
    return () => clearTimeout(t);
  }, [appointmentId]);

  const rupees = `₹${(amount / 100).toLocaleString("en-IN")}`;
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-stone-950/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-3xl bg-white p-7 text-center shadow-2xl">
        {error ? (
          <>
            <p className="text-red-700">{error}</p>
            <Button variant="ghost" className="mt-5 w-full" onClick={onDone}>
              Close
            </Button>
          </>
        ) : ref ? (
          <>
            <CheckCircle2 size={56} className="mx-auto text-teal-700" />
            <h2 className="mt-3 text-xl font-semibold">Payment successful</h2>
            <p className="font-display mt-1 text-4xl font-semibold">{rupees}</p>
            <p className="mt-2 text-sm text-stone-600">{description}</p>
            <dl className="mt-5 space-y-1.5 rounded-xl bg-stone-50 p-4 text-left text-sm">
              <div className="flex justify-between">
                <dt className="text-stone-500">Paid via</dt>
                <dd className="font-medium">UPI</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-stone-500">Reference</dt>
                <dd className="font-mono">{ref}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-stone-500">Time</dt>
                <dd>{new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-stone-400">Demo payment, no money moved.</p>
            <Button className="mt-5 w-full" onClick={onDone}>
              Show my check-in QR
            </Button>
          </>
        ) : (
          <>
            <Loader2 size={48} className="mx-auto animate-spin text-teal-700" />
            <h2 className="mt-4 text-lg font-semibold">Processing payment</h2>
            <p className="font-display mt-1 text-3xl font-semibold">{rupees}</p>
            <p className="mt-2 text-sm text-stone-500">Confirming with your UPI app…</p>
          </>
        )}
      </div>
    </div>
  );
}
