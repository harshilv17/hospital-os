"use client";
import { Bell, CalendarPlus, CheckCircle2, CreditCard, FileText, Pill, Plus } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, PageTitle, Status } from "@/components/ui";
import { api, fmtDay, istDay, openFile } from "@/lib/api";
import { DemoPayment } from "@/components/DemoPayment";
import { payForAppointment } from "@/lib/razorpay";
import { usePoll, useSession } from "@/lib/useSession";

interface Appointment {
  id: number;
  day: string;
  slot: string;
  token: number;
  status: string;
  reason: string;
  checkin_code: string;
  doctor: string;
  department: string;
  room: string;
  now_serving: number | null;
  ahead: number;
  paid_at: string | null;
  fee: number;
}
interface Item {
  medicine: string;
  dose: string;
  frequency: string;
  timing: string;
  duration_days: number;
}
interface Lab {
  id: number;
  test: string;
  status: string;
  report_name: string | null;
}
interface Visit {
  id: number;
  day: string;
  doctor: string;
  department: string;
  note: { diagnosis: string; plan: string };
  patient_summary: string;
  follow_up_date: string | null;
  dispensed_at: string | null;
  items: Item[];
  labs: Lab[];
}
interface Reminder {
  kind: "medicine" | "revisit";
  title: string;
  detail: string;
  start: string;
  end: string;
  times: string[];
}

function TokenQR({ code }: { code: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(code, { margin: 1, width: 240 }).then(setSrc);
  }, [code]);
  return src ? <img src={src} alt={`Check-in QR code ${code}`} className="size-32 rounded-lg border border-stone-200" /> : <div className="size-32" />;
}

function TokenCard({ a, onCancel, onPaid }: { a: Appointment; onCancel: () => void; onPaid: () => void }) {
  const today = a.day === istDay();
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [demo, setDemo] = useState<{ amount: number; description: string } | null>(null);
  async function pay() {
    setPaying(true);
    setPayError("");
    try {
      const r = await payForAppointment(a.id);
      if (r === "paid") onPaid();
      else if (r !== "closed") setDemo(r);
    } catch (e) {
      setPayError((e as Error).message);
    }
    setPaying(false);
  }
  return (
    <Card className="flex flex-wrap gap-5">
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <Status status={a.status} />
          <span className="text-sm text-stone-500">{today ? "Today" : fmtDay(a.day)} · {a.slot}</span>
        </div>
        <p className="mt-3 text-sm text-stone-500">Token</p>
        <p className="font-display text-5xl font-semibold leading-none">{a.token}</p>
        <p className="mt-3 font-medium">{a.doctor}</p>
        <p className="text-sm text-stone-500">
          {a.department} · {a.room}
        </p>
        {today && a.status === "checked_in" && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {a.ahead === 0 ? "You are next." : `${a.ahead} ${a.ahead === 1 ? "patient" : "patients"} ahead of you.`}
            {a.now_serving ? ` Now serving token ${a.now_serving}.` : ""}
          </p>
        )}
        {a.status === "in_consult" && <p className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900">Please go to {a.room} now.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {a.paid_at ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800">
              <CheckCircle2 size={16} /> Fee ₹{a.fee} paid
            </span>
          ) : (
            <Button onClick={pay} disabled={paying}>
              <CreditCard size={16} /> {paying ? "Opening…" : `Pay ₹${a.fee} by UPI / card`}
            </Button>
          )}
          {a.status === "booked" && (
            <button onClick={onCancel} className="text-sm font-medium text-red-700 hover:underline">
              Cancel token
            </button>
          )}
        </div>
        {!a.paid_at && a.status === "booked" && (
          <p className="mt-2 text-sm text-stone-500">Your check-in QR appears here after payment. Paying cash? Pay at the desk first.</p>
        )}
        {payError && <p className="mt-2 text-sm text-red-700">{payError}</p>}
        {demo && (
          <DemoPayment
            appointmentId={a.id}
            amount={demo.amount}
            description={demo.description}
            onDone={() => {
              setDemo(null);
              onPaid();
            }}
          />
        )}
      </div>
      {a.status === "booked" && a.paid_at && (
        <div className="text-center">
          <TokenQR code={a.checkin_code} />
          <p className="mt-1 font-mono text-xs tracking-widest text-stone-500">{a.checkin_code}</p>
          <p className="text-xs text-stone-500">Scan at the kiosk</p>
        </div>
      )}
    </Card>
  );
}

export default function PatientHome() {
  const user = useSession("patient");
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [error, setError] = useState("");

  const loadAppts = () => user && api<Appointment[]>("/appointments/mine").then(setAppts, (e) => setError(e.message));
  usePoll(loadAppts, 15_000, [user]);
  useEffect(() => {
    if (!user) return;
    api<Visit[]>("/me/records").then(setVisits, (e) => setError(e.message));
    api<Reminder[]>("/me/reminders").then(setReminders, (e) => setError(e.message));
  }, [user]);

  async function cancel(id: number) {
    try {
      await api(`/appointments/${id}/cancel`, {});
      loadAppts();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!user) return null;
  const upcoming = appts.filter((a) => a.day >= istDay() && ["booked", "checked_in", "in_consult"].includes(a.status));

  return (
    <div className="space-y-10">
      <PageTitle
        title={`Namaste, ${user.name.split(" ")[0]}`}
        sub="Your tokens, prescriptions, reports and reminders."
        right={
          <Link href="/book/" className="inline-flex items-center gap-2 rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-900">
            <Plus size={16} /> Book OPD token
          </Link>
        }
      />
      <Alert>{error}</Alert>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Upcoming tokens</h2>
        {upcoming.length ? (
          <div className="grid gap-4 md:grid-cols-2">
            {upcoming.map((a) => (
              <TokenCard key={a.id} a={a} onCancel={() => cancel(a.id)} onPaid={loadAppts} />
            ))}
          </div>
        ) : (
          <Empty>No upcoming tokens.</Empty>
        )}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Bell size={18} /> Reminders
          </h2>
          {reminders.length > 0 && (
            <Button variant="soft" onClick={() => openFile("/me/reminders.ics", "hms-reminders.ics").catch((e) => setError(e.message))}>
              <CalendarPlus size={16} /> Add all to my phone calendar
            </Button>
          )}
        </div>
        {reminders.length ? (
          <Card className="divide-y divide-stone-100 p-0">
            {reminders.map((r, i) => (
              <div key={i} className="flex items-start gap-3 px-5 py-3.5">
                <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${r.kind === "medicine" ? "bg-teal-50 text-teal-800" : "bg-sky-50 text-sky-800"}`}>
                  {r.kind === "medicine" ? <Pill size={16} /> : <CalendarPlus size={16} />}
                </span>
                <div className="flex-1">
                  <p className="font-medium">{r.title}</p>
                  <p className="text-sm text-stone-500">{r.detail}</p>
                </div>
                <p className="text-right text-sm text-stone-600">
                  {r.times.join(", ") || "When needed"}
                  <span className="block text-xs text-stone-400">{r.kind === "revisit" ? fmtDay(r.start) : `until ${fmtDay(r.end)}`}</span>
                </p>
              </div>
            ))}
          </Card>
        ) : (
          <Empty>No active medicines or revisits.</Empty>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Visits and records</h2>
        {visits === null ? null : visits.length === 0 ? (
          <Empty>Your prescriptions and reports will appear here after your first visit.</Empty>
        ) : (
          <div className="space-y-4">
            {visits.map((v) => (
              <Card key={v.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-lg font-semibold">{v.note.diagnosis || "Consultation"}</h3>
                  <span className="text-sm text-stone-500">
                    {fmtDay(v.day)} · {v.doctor}, {v.department}
                  </span>
                </div>
                {v.patient_summary && <p className="mt-3 rounded-xl bg-stone-50 p-4 text-[15px] leading-relaxed text-stone-800">{v.patient_summary}</p>}

                {v.items.length > 0 && (
                  <div className="mt-4">
                    <p className="mb-2 text-sm font-semibold text-stone-500">
                      Prescription {v.dispensed_at ? "· collected from pharmacy" : ""}
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="text-left text-stone-500">
                          <tr>
                            <th className="py-1.5 pr-4 font-medium">Medicine</th>
                            <th className="py-1.5 pr-4 font-medium">Dose</th>
                            <th className="py-1.5 pr-4 font-medium">When</th>
                            <th className="py-1.5 font-medium">Days</th>
                          </tr>
                        </thead>
                        <tbody>
                          {v.items.map((it, i) => (
                            <tr key={i} className="border-t border-stone-100">
                              <td className="py-2 pr-4 font-medium">{it.medicine}</td>
                              <td className="py-2 pr-4">{it.dose}</td>
                              <td className="py-2 pr-4">
                                {it.frequency} {it.timing && <span className="text-stone-500">· {it.timing}</span>}
                              </td>
                              <td className="py-2">{it.duration_days}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {v.labs.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {v.labs.map((l) =>
                      l.status === "reported" ? (
                        <Button key={l.id} variant="soft" onClick={() => openFile(`/reports/${l.id}`).catch((e) => setError(e.message))}>
                          <FileText size={15} /> {l.test} report
                        </Button>
                      ) : (
                        <span key={l.id} className="inline-flex items-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-sm text-stone-600">
                          {l.test} <Status status="ordered" />
                        </span>
                      ),
                    )}
                  </div>
                )}
                {v.follow_up_date && <p className="mt-4 text-sm text-stone-600">Revisit on {fmtDay(v.follow_up_date)}.</p>}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
