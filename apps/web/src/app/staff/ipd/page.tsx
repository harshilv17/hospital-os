"use client";
import { AlertTriangle, BedDouble, FileText, Plus, Receipt, Sparkles, Trash2, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Recorder } from "@/components/Recorder";
import { Alert, Button, Card, Empty, Field, PageTitle, inputBase, inputCls } from "@/components/ui";
import { api, rupees, type User } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface Bed {
  ward_id: number;
  ward: string;
  daily_rate: number;
  bed_id: number;
  label: string;
  admission_id: number | null;
  patient: string | null;
  age: number | null;
  gender: string | null;
  doctor: string | null;
  reason: string | null;
  admitted_at: string | null;
  summary_signed_at: string | null;
  mine: boolean | null;
}
interface Med {
  medicine: string;
  dose: string;
  frequency: string;
  timing: string;
  durationDays: number;
}
interface Summary {
  diagnosis: string;
  presentingComplaints: string;
  hospitalCourse: string;
  investigations: string;
  conditionAtDischarge: string;
  medicines: Med[];
  advice: string;
  followUpDays: number | null;
}
interface Detail {
  id: number;
  patient: string;
  age: number | null;
  gender: string | null;
  phone: string;
  doctor: string;
  ward: string;
  bed: string;
  reason: string;
  admitted_at: string;
  summary: Summary | null;
  summary_signed_at: string | null;
  discharged_at: string | null;
  bill_id: number | null;
  notes: { id: number; text: string; at: string; author: string }[];
  bill: { lines: { description: string; qty: number; rate: number; amount: number }[]; total: number };
}

const dt = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const TEXT: [keyof Summary, string][] = [
  ["presentingComplaints", "Presenting complaints"],
  ["hospitalCourse", "Course in hospital"],
  ["investigations", "Investigations"],
  ["conditionAtDischarge", "Condition at discharge"],
  ["advice", "Advice"],
];

function DischargeEditor({ d, onDone }: { d: Detail; onDone: () => void }) {
  const [s, setS] = useState<Summary | null>(d.summary);
  const [flags, setFlags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function draft() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ summary: Summary; flags: string[] }>(`/ipd/admissions/${d.id}/discharge-draft`, {});
      setS(r.summary);
      setFlags(r.flags);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function sign() {
    setBusy(true);
    try {
      await api(`/ipd/admissions/${d.id}/summary`, { summary: s });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const setMed = (i: number, p: Partial<Med>) => s && setS({ ...s, medicines: s.medicines.map((m, j) => (j === i ? { ...m, ...p } : m)) });
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <FileText size={18} /> Discharge summary {d.summary_signed_at && <span className="text-sm font-normal text-teal-800">· signed {dt(d.summary_signed_at)}</span>}
        </h3>
        <span className="flex gap-2">
          {!s && (
            <Button
              variant="ghost"
              onClick={() => setS({ diagnosis: "", presentingComplaints: d.reason, hospitalCourse: "", investigations: "", conditionAtDischarge: "", medicines: [], advice: "", followUpDays: null })}
            >
              Write it myself
            </Button>
          )}
          <Button variant="soft" onClick={draft} disabled={busy || d.notes.length === 0}>
            <Sparkles size={16} /> {busy ? "Working…" : "Draft from progress notes"}
          </Button>
        </span>
      </div>
      <Alert>{error}</Alert>
      {flags.length > 0 && (
        <Alert tone="warn">
          <AlertTriangle size={14} className="mr-1 inline" />
          Not found in the notes, check before signing: {flags.join(", ")}
        </Alert>
      )}
      {s && (
        <>
          <Field label="Final diagnosis">
            <input className={inputCls} value={s.diagnosis} onChange={(e) => setS({ ...s, diagnosis: e.target.value })} />
          </Field>
          {TEXT.map(([k, label]) => (
            <Field key={k} label={label}>
              <textarea className={inputCls} rows={k === "hospitalCourse" ? 4 : 2} value={s[k] as string} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
            </Field>
          ))}
          <div>
            <span className="mb-1.5 block text-sm font-medium text-stone-700">Discharge medicines</span>
            {s.medicines.map((m, i) => (
              <div key={i} className={`mb-2 grid grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2 rounded-xl ${flags.includes(m.medicine) ? "bg-amber-50 p-1" : ""}`}>
                <input className={inputCls} value={m.medicine} placeholder="Medicine" onChange={(e) => setMed(i, { medicine: e.target.value })} />
                <input className={inputCls} value={m.dose} placeholder="Dose" onChange={(e) => setMed(i, { dose: e.target.value })} />
                <input className={inputCls} value={m.frequency} placeholder="1-0-1" onChange={(e) => setMed(i, { frequency: e.target.value })} />
                <input className={inputCls} type="number" min={1} value={m.durationDays} aria-label="Days" onChange={(e) => setMed(i, { durationDays: Number(e.target.value) })} />
                <button aria-label="Remove medicine" className="px-1 text-stone-400 hover:text-red-600" onClick={() => setS({ ...s, medicines: s.medicines.filter((_, j) => j !== i) })}>
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <Button variant="ghost" onClick={() => setS({ ...s, medicines: [...s.medicines, { medicine: "", dose: "", frequency: "", timing: "", durationDays: 5 }] })}>
              <Plus size={15} /> Medicine
            </Button>
          </div>
          <Field label="Review after (days)">
            <input className={`${inputBase} w-32`} type="number" min={1} value={s.followUpDays ?? ""} onChange={(e) => setS({ ...s, followUpDays: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Button className="w-full" onClick={sign} disabled={busy || !s.diagnosis.trim()}>
            Sign discharge summary
          </Button>
        </>
      )}
    </Card>
  );
}

function AdmissionPanel({ id, user, onChange }: { id: number; user: User; onChange: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const [charge, setCharge] = useState({ description: "", amount: "" });
  const [paidBy, setPaidBy] = useState<"cash" | "upi" | "card">("cash");
  const [error, setError] = useState("");
  const load = () => api<Detail>(`/ipd/admissions/${id}`).then(setD, (e) => setError(e.message));
  useEffect(() => {
    setD(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      await load();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!d) return <Alert>{error}</Alert>;
  const doctor = user.role === "doctor";
  const reception = user.role === "reception";
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="text-xl font-semibold">{d.patient}</h2>
        <p className="text-sm text-stone-600">
          {[d.age && `${d.age} y`, d.gender, d.phone].filter(Boolean).join(" · ")} · {d.ward} {d.bed} · {d.doctor}
        </p>
        <p className="mt-2 text-sm">
          <span className="text-stone-500">Admitted {dt(d.admitted_at)} for </span>
          {d.reason}
        </p>
        <Alert>{error}</Alert>
      </Card>

      <Card className="space-y-3">
        <h3 className="font-semibold">Progress notes</h3>
        {d.notes.length === 0 ? (
          <Empty>No notes yet.</Empty>
        ) : (
          <ol className="space-y-3 border-l-2 border-teal-100 pl-4">
            {d.notes.map((n) => (
              <li key={n.id} className="text-sm">
                <p className="text-xs text-stone-500">
                  {dt(n.at)} · {n.author}
                </p>
                <p>{n.text}</p>
              </li>
            ))}
          </ol>
        )}
        {doctor && !d.discharged_at && (
          <>
            <Recorder onText={(t) => setNote((p) => (p ? `${p} ${t}` : t))} />
            <textarea className={inputCls} rows={3} placeholder="Today's findings, vitals, treatment changes…" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button
              disabled={note.trim().length < 3}
              onClick={() =>
                run(async () => {
                  await api(`/ipd/admissions/${id}/notes`, { text: note });
                  setNote("");
                })
              }
            >
              Add note
            </Button>
          </>
        )}
      </Card>

      {doctor && !d.discharged_at && <DischargeEditor key={d.summary_signed_at ?? "new"} d={d} onDone={() => run(async () => {})} />}

      <Card className="space-y-3">
        <h3 className="flex items-center gap-2 font-semibold">
          <Receipt size={18} /> Bill so far
        </h3>
        <ul className="divide-y divide-stone-100 text-sm">
          {d.bill.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-2">
              <span>
                {l.description} {l.qty > 1 && <span className="text-stone-500">· {l.qty} × {rupees(l.rate)}</span>}
              </span>
              <span className="tabular-nums">{rupees(l.amount)}</span>
            </li>
          ))}
          <li className="flex justify-between py-2 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{rupees(d.bill.total)}</span>
          </li>
        </ul>
        {reception && !d.discharged_at && (
          <>
            <div className="flex gap-2">
              <input className={inputCls} placeholder="Charge, e.g. X-ray chest" value={charge.description} onChange={(e) => setCharge({ ...charge, description: e.target.value })} />
              <input className={`${inputBase} w-28`} type="number" min={1} placeholder="₹" value={charge.amount} onChange={(e) => setCharge({ ...charge, amount: e.target.value })} />
              <Button
                variant="ghost"
                disabled={!charge.description.trim() || !Number(charge.amount)}
                onClick={() =>
                  run(async () => {
                    await api(`/ipd/admissions/${id}/charges`, { description: charge.description, amount: Number(charge.amount) });
                    setCharge({ description: "", amount: "" });
                  })
                }
              >
                Add
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 pt-3">
              <select className={`${inputBase} w-32`} value={paidBy} onChange={(e) => setPaidBy(e.target.value as typeof paidBy)} aria-label="Paid by">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
              </select>
              <Button
                className="ml-auto"
                disabled={!d.summary_signed_at}
                title={d.summary_signed_at ? "" : "Waiting for the doctor to sign the discharge summary"}
                onClick={() =>
                  run(async () => {
                    const r = await api<{ billId: number }>(`/ipd/admissions/${id}/discharge`, { paidBy });
                    window.open(`/bill/?id=${r.billId}`, "_blank");
                  })
                }
              >
                Final bill & discharge
              </Button>
            </div>
            {!d.summary_signed_at && <p className="text-xs text-stone-500">Discharge unlocks once the doctor signs the summary.</p>}
          </>
        )}
      </Card>
    </div>
  );
}

function AdmitForm({ beds, onDone }: { beds: Bed[]; onDone: (id: number) => void }) {
  const [doctors, setDoctors] = useState<{ id: number; name: string }[]>([]);
  const [f, setF] = useState({ name: "", phone: "", age: "", gender: "", doctorId: 0, bedId: 0, reason: "" });
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ doctors: { id: number; name: string }[] }[]>("/departments").then((deps) => setDoctors(deps.flatMap((d) => d.doctors)));
  }, []);
  const free = beds.filter((b) => !b.admission_id);

  async function submit() {
    setError("");
    try {
      const r = await api<{ id: number }>("/ipd/admissions", {
        ...f,
        age: f.age ? Number(f.age) : undefined,
        gender: f.gender || undefined,
      });
      onDone(r.id);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 font-semibold">
        <UserPlus size={18} /> Admit a patient
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <input className={inputCls} placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className={inputCls} placeholder="Mobile" inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <input className={inputCls} placeholder="Age" type="number" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} />
        <select className={inputCls} value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })} aria-label="Gender">
          <option value="">Gender</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="other">Other</option>
        </select>
      </div>
      <select className={inputCls} value={f.doctorId} onChange={(e) => setF({ ...f, doctorId: Number(e.target.value) })} aria-label="Doctor">
        <option value={0}>Treating doctor</option>
        {doctors.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <select className={inputCls} value={f.bedId} onChange={(e) => setF({ ...f, bedId: Number(e.target.value) })} aria-label="Bed">
        <option value={0}>Bed ({free.length} free)</option>
        {free.map((b) => (
          <option key={b.bed_id} value={b.bed_id}>
            {b.ward} {b.label} · {rupees(b.daily_rate)}/day
          </option>
        ))}
      </select>
      <textarea className={inputCls} rows={2} placeholder="Reason for admission" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      <Button className="w-full" onClick={submit} disabled={!f.name || !f.phone || !f.doctorId || !f.bedId || f.reason.trim().length < 3}>
        Admit
      </Button>
      <Alert>{error}</Alert>
    </Card>
  );
}

export default function Ipd() {
  const user = useSession("reception", "doctor", "owner");
  const [beds, setBeds] = useState<Bed[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [admitting, setAdmitting] = useState(false);
  const load = () => user && api<Bed[]>("/ipd/board").then(setBeds);
  usePoll(load, 15_000, [user]);

  if (!user) return null;
  const wards = [...new Set(beds.map((b) => b.ward))];
  const occupied = beds.filter((b) => b.admission_id).length;
  const canOpen = (b: Bed) => b.admission_id && (user.role !== "doctor" || b.mine);
  return (
    <div>
      <PageTitle
        title={user.role === "doctor" ? "In-patients" : "Beds"}
        sub={`${occupied} of ${beds.length} beds occupied.`}
        right={
          user.role === "reception" && (
            <Button onClick={() => (setAdmitting(true), setOpen(null))}>
              <UserPlus size={16} /> Admit
            </Button>
          )
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_440px]">
        <div className="space-y-5">
          {wards.map((w) => {
            const list = beds.filter((b) => b.ward === w);
            return (
              <section key={w}>
                <h2 className="mb-2 text-sm font-semibold text-stone-600">
                  {w} · {rupees(list[0].daily_rate)}/day · {list.filter((b) => !b.admission_id).length} free
                </h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {list.map((b) => (
                    <button
                      key={b.bed_id}
                      disabled={!canOpen(b)}
                      onClick={() => (setOpen(b.admission_id), setAdmitting(false))}
                      className={`rounded-xl border p-3 text-left text-sm transition ${
                        b.admission_id
                          ? `border-teal-200 bg-teal-50 ${canOpen(b) ? "hover:border-teal-500" : ""} ${open === b.admission_id ? "ring-2 ring-teal-700" : ""}`
                          : "border-dashed border-stone-300 bg-white text-stone-400"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-semibold text-stone-800">
                        <BedDouble size={14} /> {b.label}
                      </span>
                      {b.admission_id ? (
                        <>
                          <span className="block truncate">{b.patient}</span>
                          <span className="block truncate text-xs text-stone-500">{b.doctor}</span>
                          {b.summary_signed_at && <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 text-xs font-semibold text-amber-900">Ready to discharge</span>}
                        </>
                      ) : (
                        <span className="block">Free</span>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        <div>
          {admitting ? (
            <AdmitForm
              beds={beds}
              onDone={(id) => {
                setAdmitting(false);
                setOpen(id);
                load();
              }}
            />
          ) : open ? (
            <AdmissionPanel id={open} user={user} onChange={load} />
          ) : (
            <Empty>{user.role === "doctor" ? "Pick one of your patients to write notes or the discharge summary." : "Pick an occupied bed to see the patient and bill."}</Empty>
          )}
        </div>
      </div>
    </div>
  );
}
