"use client";
import { AlertTriangle, Check, PackagePlus, Plus, Receipt, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Field, PageTitle, inputBase, inputCls } from "@/components/ui";
import { api, istDay, rupees } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface RxItem {
  medicine: string;
  dose: string;
  frequency: string;
  timing: string;
  duration_days: number;
}
interface Rx {
  id: number;
  signed_at: string;
  dispensed_at: string | null;
  bill_id: number | null;
  patient: string;
  phone: string;
  doctor: string;
  token: number;
  items: RxItem[];
}
interface Batch {
  id: number;
  batch: string;
  expiry: string;
  mrp: number;
  qty: number;
}
interface Medicine {
  id: number;
  name: string;
  gst_rate: number;
  reorder_level: number;
  in_stock: number;
  next_expiry: string | null;
  batches: Batch[];
}
interface Line {
  medicineId: number; // 0 = not stocked here, patient buys elsewhere
  qty: number;
  label?: string;
}

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

/** Units for a course: 1-0-1 for 5 days = 10; SOS = 0 so the pharmacist decides. */
const unitsFor = (f: string, days: number) => {
  const m = f.trim().match(/^(\d)\s*-\s*(\d)\s*-\s*(\d)$/);
  return m ? (+m[1] + +m[2] + +m[3]) * Math.max(days, 1) : 0;
};

/** The doctor writes "Amlodipine 5 mg"; the shelf has "Amlodipine 5 mg". Match on first word, prefer the same strength. */
function matchMedicine(it: RxItem, stock: Medicine[]) {
  const word = it.medicine.toLowerCase().split(/\s+/)[0];
  const strength = (it.dose.match(/\d+/) ?? [""])[0];
  const same = stock.filter((m) => m.name.toLowerCase().startsWith(word));
  return (same.find((m) => strength && m.name.includes(strength)) ?? same[0])?.id ?? 0;
}

/** Price the way the server will: soonest-expiring batches first. */
function price(m: Medicine | undefined, qty: number) {
  if (!m) return 0;
  let left = qty;
  let sum = 0;
  for (const b of m.batches.filter((b) => b.expiry > istDay())) {
    const take = Math.min(b.qty, left);
    sum += take * b.mrp;
    left -= take;
  }
  return left > 0 ? NaN : sum;
}

function BillForm({ stock, rx, onDone }: { stock: Medicine[]; rx?: Rx; onDone: () => void }) {
  const [lines, setLines] = useState<Line[]>(
    rx ? rx.items.map((it) => ({ medicineId: matchMedicine(it, stock), qty: unitsFor(it.frequency, it.duration_days), label: `${it.medicine} ${it.dose} · ${it.frequency} × ${it.duration_days} d` })) : [{ medicineId: 0, qty: 1 }],
  );
  const [patientName, setPatientName] = useState("");
  const [paidBy, setPaidBy] = useState<"cash" | "upi" | "card">("cash");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const byId = new Map(stock.map((m) => [m.id, m]));
  const billed = lines.filter((l) => l.medicineId && l.qty > 0);
  const total = billed.reduce((s, l) => s + price(byId.get(l.medicineId), l.qty), 0);
  const set = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ billId: number | null }>("/pharmacy/bills", {
        consultationId: rx?.id,
        patientName,
        paidBy,
        items: billed.map((l) => ({ medicineId: l.medicineId, qty: l.qty })),
      });
      if (r.billId) window.open(`/bill/?id=${r.billId}`, "_blank");
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-3 rounded-xl bg-stone-50 p-3">
      {!rx && <input className={inputCls} placeholder="Customer name (optional)" value={patientName} onChange={(e) => setPatientName(e.target.value)} />}
      {lines.map((l, i) => {
        const m = byId.get(l.medicineId);
        const amt = price(m, l.qty);
        return (
          <div key={i}>
            {l.label && <p className="mb-1 text-xs text-stone-500">Rx: {l.label}</p>}
            <div className="flex gap-2">
              <select className={inputCls} value={l.medicineId} onChange={(e) => set(i, { medicineId: Number(e.target.value) })} aria-label="Medicine">
                <option value={0}>{rx ? "Not stocked, patient buys elsewhere" : "Pick a medicine"}</option>
                {stock.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.in_stock === 0}>
                    {s.name} ({s.in_stock} in stock)
                  </option>
                ))}
              </select>
              <input className={`${inputBase} w-24`} type="number" min={0} value={l.qty} aria-label="Quantity" onChange={(e) => set(i, { qty: Number(e.target.value) })} />
              {!rx && (
                <button className="px-2 text-stone-400 hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            {l.medicineId > 0 && l.qty > 0 && (
              <p className={`mt-1 text-right text-xs ${Number.isNaN(amt) ? "text-red-700" : "text-stone-500"}`}>
                {Number.isNaN(amt) ? `Only ${m?.in_stock} in stock` : rupees(amt)}
              </p>
            )}
          </div>
        );
      })}
      {!rx && (
        <Button variant="soft" onClick={() => setLines([...lines, { medicineId: 0, qty: 1 }])}>
          <Plus size={15} /> Add medicine
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 pt-3">
        <select className={`${inputBase} w-32`} value={paidBy} onChange={(e) => setPaidBy(e.target.value as typeof paidBy)} aria-label="Paid by">
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
          <option value="card">Card</option>
        </select>
        <span className="ml-auto text-lg font-semibold">{Number.isNaN(total) ? "—" : rupees(total)}</span>
        <Button onClick={submit} disabled={busy || Number.isNaN(total) || (!rx && billed.length === 0)}>
          <Receipt size={16} /> {billed.length ? "Bill & dispense" : "Mark dispensed"}
        </Button>
      </div>
      <Alert>{error}</Alert>
    </div>
  );
}

function Prescriptions({ stock, reload }: { stock: Medicine[]; reload: () => void }) {
  const [rows, setRows] = useState<Rx[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState("");
  const load = () => api<Rx[]>("/pharmacy/queue").then(setRows, (e) => setError(e.message));
  usePoll(load, 10_000, []);
  if (rows.length === 0) return <Empty>No prescriptions in the last two days. They arrive here as soon as the doctor signs.</Empty>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Alert>{error}</Alert>
      {rows.map((r) => (
        <Card key={r.id} className={r.dispensed_at ? "opacity-60" : ""}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">
              {r.patient} <span className="font-normal text-stone-500">· token {r.token}</span>
            </h2>
            <span className="text-sm text-stone-500">{time(r.signed_at)}</span>
          </div>
          <p className="text-sm text-stone-500">
            {r.doctor} · {r.phone}
          </p>
          {open === r.id ? (
            <BillForm
              stock={stock}
              rx={r}
              onDone={() => {
                setOpen(null);
                load();
                reload();
              }}
            />
          ) : (
            <>
              <ul className="mt-3 divide-y divide-stone-100 text-sm">
                {r.items.map((it, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span>
                      <b>{it.medicine}</b> {it.dose}
                    </span>
                    <span className="text-right text-stone-600">
                      {it.frequency} {it.timing && `· ${it.timing}`} · {it.duration_days} d
                    </span>
                  </li>
                ))}
              </ul>
              {r.dispensed_at ? (
                <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-teal-800">
                  <Check size={16} /> Dispensed {time(r.dispensed_at)}
                  {r.bill_id && (
                    <a className="ml-auto underline" href={`/bill/?id=${r.bill_id}`} target="_blank">
                      Bill #{r.bill_id}
                    </a>
                  )}
                </p>
              ) : (
                <Button className="mt-3 w-full" onClick={() => setOpen(r.id)}>
                  Bill & dispense
                </Button>
              )}
            </>
          )}
        </Card>
      ))}
    </div>
  );
}

function Stock({ stock, reload }: { stock: Medicine[]; reload: () => void }) {
  const [b, setB] = useState({ medicineId: 0, batch: "", expiry: "", mrp: "", qty: "" });
  const [m, setM] = useState({ name: "", gstRate: 12, reorderLevel: 30 });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const soon = istDay(60);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setError("");
    setMsg("");
    try {
      await fn();
      setMsg(ok);
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200 text-left text-stone-500">
            <tr>
              <th className="px-4 py-3 font-medium">Medicine</th>
              <th className="px-4 py-3 text-right font-medium">In stock</th>
              <th className="px-4 py-3 font-medium">Batches (soonest expiry first)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {stock.map((s) => {
              const low = s.in_stock < s.reorder_level;
              return (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    <b>{s.name}</b>
                    <span className="block text-xs text-stone-500">GST {s.gst_rate}% · reorder below {s.reorder_level}</span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {s.in_stock}
                    {low && (
                      <span className="mt-0.5 flex items-center justify-end gap-1 text-xs font-semibold text-amber-800">
                        <AlertTriangle size={12} /> Reorder
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {s.batches.map((x) => (
                      <span key={x.id} className={`mr-1.5 mb-1 inline-block rounded-md px-2 py-0.5 ${x.expiry <= istDay() ? "bg-red-50 text-red-800 line-through" : x.expiry <= soon ? "bg-amber-50 text-amber-900" : "bg-stone-100"}`}>
                        {x.batch} · {x.qty} · exp {x.expiry.slice(0, 7)} · {rupees(x.mrp)}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <div className="space-y-4">
        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <PackagePlus size={18} /> Stock received
          </h2>
          <select className={inputCls} value={b.medicineId} onChange={(e) => setB({ ...b, medicineId: Number(e.target.value) })} aria-label="Medicine">
            <option value={0}>Pick a medicine</option>
            {stock.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Batch">
              <input className={inputCls} value={b.batch} onChange={(e) => setB({ ...b, batch: e.target.value })} />
            </Field>
            <Field label="Expiry">
              <input className={inputCls} type="date" min={istDay(1)} value={b.expiry} onChange={(e) => setB({ ...b, expiry: e.target.value })} />
            </Field>
            <Field label="MRP per unit">
              <input className={inputCls} type="number" step="0.01" min="0" value={b.mrp} onChange={(e) => setB({ ...b, mrp: e.target.value })} />
            </Field>
            <Field label="Units">
              <input className={inputCls} type="number" min="1" value={b.qty} onChange={(e) => setB({ ...b, qty: e.target.value })} />
            </Field>
          </div>
          <Button
            className="w-full"
            disabled={!b.medicineId || !b.batch || !b.expiry || !b.mrp || !b.qty}
            onClick={() =>
              run(async () => {
                await api("/pharmacy/batches", { ...b, mrp: Number(b.mrp), qty: Number(b.qty) });
                setB({ medicineId: 0, batch: "", expiry: "", mrp: "", qty: "" });
              }, "Stock added.")
            }
          >
            Add to stock
          </Button>
        </Card>
        <Card className="space-y-3">
          <h2 className="font-semibold">New medicine</h2>
          <input className={inputCls} placeholder="Name and strength, e.g. Losartan 50 mg" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="GST">
              <select className={inputCls} value={m.gstRate} onChange={(e) => setM({ ...m, gstRate: Number(e.target.value) })}>
                {[0, 5, 12, 18].map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reorder below">
              <input className={inputCls} type="number" min="0" value={m.reorderLevel} onChange={(e) => setM({ ...m, reorderLevel: Number(e.target.value) })} />
            </Field>
          </div>
          <Button
            variant="ghost"
            className="w-full"
            disabled={m.name.trim().length < 2}
            onClick={() =>
              run(async () => {
                await api("/pharmacy/medicines", m);
                setM({ name: "", gstRate: 12, reorderLevel: 30 });
              }, "Medicine added. Now add its stock.")
            }
          >
            Add medicine
          </Button>
        </Card>
        <Alert tone="info">{msg}</Alert>
        <Alert>{error}</Alert>
      </div>
    </div>
  );
}

const TABS = ["Prescriptions", "Counter sale", "Stock"] as const;

export default function Pharmacy() {
  const user = useSession("pharmacy");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Prescriptions");
  const [stock, setStock] = useState<Medicine[]>([]);
  const [saleKey, setSaleKey] = useState(0);
  const loadStock = () => api<Medicine[]>("/pharmacy/stock").then(setStock);
  useEffect(() => {
    if (user) loadStock();
  }, [user]);

  if (!user) return null;
  const alerts = stock.filter((s) => s.in_stock < s.reorder_level).length;
  return (
    <div>
      <PageTitle title="Pharmacy" sub={alerts ? `${alerts} medicine${alerts > 1 ? "s" : ""} below reorder level.` : "Stock is healthy."} />
      <div className="mb-5 flex gap-1 rounded-xl bg-stone-200/60 p-1 text-sm font-medium sm:w-fit" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-2 ${tab === t ? "bg-white shadow-sm" : "text-stone-600"}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === "Prescriptions" && <Prescriptions stock={stock} reload={loadStock} />}
      {tab === "Counter sale" && (
        <Card className="max-w-xl">
          <h2 className="font-semibold">Sale without a prescription from this hospital</h2>
          <BillForm
            key={saleKey}
            stock={stock}
            onDone={() => {
              setSaleKey(saleKey + 1);
              loadStock();
            }}
          />
        </Card>
      )}
      {tab === "Stock" && <Stock stock={stock} reload={loadStock} />}
    </div>
  );
}
