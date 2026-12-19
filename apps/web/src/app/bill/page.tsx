"use client";
import { Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Card } from "@/components/ui";
import { api, rupees } from "@/lib/api";
import { useSession } from "@/lib/useSession";

interface Bill {
  id: number;
  kind: "pharmacy" | "ipd";
  patient_name: string;
  phone: string | null;
  total: number;
  gst: number;
  paid_by: string;
  created_at: string;
  cashier: string;
  admitted_at: string | null;
  discharged_at: string | null;
  hospital: string;
  gstin: string | null;
  items: { description: string; batch: string | null; expiry: string | null; qty: number; rate: number; gst_rate: number; amount: number }[];
}

const dt = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function BillPage() {
  const user = useSession("pharmacy", "reception", "owner");
  const [bill, setBill] = useState<Bill | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (user) api<Bill>(`/bills/${new URLSearchParams(location.search).get("id")}`).then(setBill, (e) => setError(e.message));
  }, [user]);

  if (error) return <Alert>{error}</Alert>;
  if (!bill) return null;
  const pharmacy = bill.kind === "pharmacy";
  return (
    <Card className="mx-auto max-w-2xl print:border-0 print:shadow-none">
      <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-display text-xl font-semibold">{bill.hospital}</h1>
          <p className="text-sm text-stone-600">{pharmacy ? "Pharmacy tax invoice" : "In-patient final bill"}</p>
          {bill.gstin && <p className="text-xs text-stone-500">GSTIN {bill.gstin}</p>}
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">Bill #{bill.id}</p>
          <p className="text-stone-600">{dt(bill.created_at)}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 py-3 text-sm">
        <p>
          <span className="text-stone-500">Patient: </span>
          {bill.patient_name || "Counter sale"} {bill.phone && `· ${bill.phone}`}
        </p>
        {bill.admitted_at && (
          <p className="text-right">
            <span className="text-stone-500">Stay: </span>
            {dt(bill.admitted_at)} to {bill.discharged_at ? dt(bill.discharged_at) : "now"}
          </p>
        )}
      </div>
      <table className="w-full text-sm">
        <thead className="border-y border-stone-200 text-left text-stone-500">
          <tr>
            <th className="py-2 font-medium">Item</th>
            {pharmacy && <th className="py-2 font-medium">Batch · Exp</th>}
            <th className="py-2 text-right font-medium">{pharmacy ? "Qty" : "Days / Qty"}</th>
            <th className="py-2 text-right font-medium">Rate</th>
            {pharmacy && <th className="py-2 text-right font-medium">GST</th>}
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {bill.items.map((it, i) => (
            <tr key={i}>
              <td className="py-2">{it.description}</td>
              {pharmacy && (
                <td className="py-2 text-stone-600">
                  {it.batch} · {it.expiry}
                </td>
              )}
              <td className="py-2 text-right tabular-nums">{it.qty}</td>
              <td className="py-2 text-right tabular-nums">{rupees(it.rate)}</td>
              {pharmacy && <td className="py-2 text-right tabular-nums">{it.gst_rate}%</td>}
              <td className="py-2 text-right tabular-nums">{rupees(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 space-y-1 border-t border-stone-200 pt-3 text-right text-sm">
        {pharmacy && (
          <>
            <p className="text-stone-600">Taxable value {rupees(Math.round((bill.total - bill.gst) * 100) / 100)}</p>
            <p className="text-stone-600">
              CGST {rupees(Math.round(bill.gst * 50) / 100)} · SGST {rupees(bill.gst - Math.round(bill.gst * 50) / 100)}
            </p>
          </>
        )}
        <p className="text-lg font-semibold">Total {rupees(bill.total)}</p>
        <p className="text-stone-500">
          Paid by {bill.paid_by.toUpperCase()} · {bill.cashier}
        </p>
        {pharmacy && <p className="text-xs text-stone-500">Prices are MRP, inclusive of GST.</p>}
      </div>
      <Button className="no-print mt-5 w-full" onClick={() => window.print()}>
        <Printer size={16} /> Print
      </Button>
    </Card>
  );
}
