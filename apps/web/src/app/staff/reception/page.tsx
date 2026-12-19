"use client";
import { Monitor, QrCode, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Field, PageTitle, Status, inputBase, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface Row {
  id: number;
  token: number;
  slot: string;
  status: string;
  reason: string;
  patient: string;
  phone: string;
  doctor: string;
  doctor_id: number;
  paid_at: string | null;
  payment_ref: string | null;
  fee: number;
}
interface Department {
  name: string;
  doctors: { id: number; name: string }[];
}

export default function Reception() {
  const user = useSession("reception");
  const [rows, setRows] = useState<Row[]>([]);
  const [deps, setDeps] = useState<Department[]>([]);
  const [filter, setFilter] = useState(0);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = () => user && api<Row[]>("/queue/today").then(setRows, (e) => setError(e.message));
  usePoll(load, 10_000, [user]);
  useEffect(() => {
    if (user) api<Department[]>("/departments").then(setDeps);
  }, [user]);

  async function walkIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setError("");
    setMsg("");
    try {
      const r = await api<{ token: number }>("/appointments/walk-in", {
        ...f,
        doctorId: Number(f.doctorId),
        age: f.age ? Number(f.age) : undefined,
        gender: f.gender || undefined,
      });
      setMsg(`${f.name} checked in with token ${r.token}.`);
      form.reset();
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function paidCash(id: number) {
    try {
      await api(`/appointments/${id}/paid-cash`, {});
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function noShow(id: number) {
    try {
      await api(`/appointments/${id}/no-show`, {});
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!user) return null;
  const shown = rows.filter((r) => !filter || r.doctor_id === filter);
  const count = (s: string) => rows.filter((r) => r.status === s).length;

  return (
    <div>
      <PageTitle
        title="Front desk"
        sub={`Today: ${rows.length} tokens · ${count("checked_in")} waiting · ${count("completed")} seen · ${count("booked")} not arrived yet`}
        right={
          <div className="flex gap-2">
            <Link href="/checkin/" className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-stone-50">
              <QrCode size={16} /> Kiosk
            </Link>
            <Link href="/display/" className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-stone-50">
              <Monitor size={16} /> TV screen
            </Link>
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-0">
          <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-3">
            <h2 className="font-semibold">Today&apos;s tokens</h2>
            <select value={filter} onChange={(e) => setFilter(Number(e.target.value))} className={`${inputBase} w-auto py-1.5`} aria-label="Filter by doctor">
              <option value={0}>All doctors</option>
              {deps.flatMap((d) => d.doctors).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          {shown.length === 0 ? (
            <div className="p-5">
              <Empty>No tokens yet today.</Empty>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-stone-500">
                  <tr>
                    <th className="px-5 py-2 font-medium">Token</th>
                    <th className="py-2 pr-4 font-medium">Patient</th>
                    <th className="py-2 pr-4 font-medium">Doctor</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Fee</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className="border-t border-stone-100">
                      <td className="px-5 py-2.5">
                        <span className="font-display text-lg font-semibold">{r.token}</span> <span className="text-stone-400">{r.slot}</span>
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className="block font-medium">{r.patient}</span>
                        <span className="text-stone-500">{r.phone}</span>
                      </td>
                      <td className="py-2.5 pr-4">{r.doctor}</td>
                      <td className="py-2.5 pr-4">
                        <Status status={r.status} />
                      </td>
                      <td className="py-2.5 pr-4">
                        {r.paid_at ? (
                          <span className="text-xs font-semibold text-teal-800">₹{r.fee} {r.payment_ref === "cash" ? "cash" : "online"}</span>
                        ) : r.status === "cancelled" || r.status === "no_show" ? null : (
                          <button onClick={() => paidCash(r.id)} className="rounded-lg bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-200">
                            ₹{r.fee} received
                          </button>
                        )}
                      </td>
                      <td className="py-2.5 pr-5 text-right">
                        {["booked", "checked_in"].includes(r.status) && (
                          <button onClick={() => noShow(r.id)} className="text-xs font-medium text-stone-500 hover:text-red-700">
                            Didn&apos;t come
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="h-fit">
          <h2 className="flex items-center gap-2 font-semibold">
            <UserPlus size={18} /> Walk-in patient
          </h2>
          <p className="mt-1 text-sm text-stone-500">Gets the next free slot today and is checked in at once.</p>
          <form onSubmit={walkIn} className="mt-4 space-y-3">
            <Field label="Name">
              <input name="name" required minLength={2} className={inputCls} />
            </Field>
            <Field label="Mobile number">
              <input name="phone" required pattern="[6-9][0-9]{9}" maxLength={10} inputMode="numeric" className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Age">
                <input name="age" type="number" min={0} max={120} className={inputCls} />
              </Field>
              <Field label="Gender">
                <select name="gender" className={inputCls} defaultValue="">
                  <option value="">–</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </Field>
            </div>
            <Field label="Doctor">
              <select name="doctorId" required className={inputCls} defaultValue="">
                <option value="" disabled>
                  Select
                </option>
                {deps.map((d) => (
                  <optgroup key={d.name} label={d.name}>
                    {d.doctors.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Reason">
              <input name="reason" maxLength={300} className={inputCls} />
            </Field>
            <Alert tone="info">{msg}</Alert>
            <Alert>{error}</Alert>
            <Button className="w-full">Give token</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
