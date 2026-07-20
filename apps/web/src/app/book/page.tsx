"use client";
import { CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Field, PageTitle, inputCls } from "@/components/ui";
import { api, fmtDay, istDay } from "@/lib/api";
import { useSession } from "@/lib/useSession";

interface Doctor {
  id: number;
  name: string;
  qualification: string;
  room: string;
  fee: number;
  opd_start: string;
  opd_end: string;
}
interface Department {
  id: number;
  name: string;
  doctors: Doctor[];
}
interface Slot {
  slot: string;
  token: number;
  free: boolean;
}

const DAYS = Array.from({ length: 8 }, (_, i) => istDay(i));
const chip = (on: boolean) =>
  `rounded-xl border px-3.5 py-2 text-sm font-medium transition ${on ? "border-teal-800 bg-teal-800 text-white" : "border-stone-300 bg-white hover:border-stone-400"}`;

export default function Book() {
  const user = useSession("patient");
  const [deps, setDeps] = useState<Department[]>([]);
  const [depId, setDepId] = useState<number | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [day, setDay] = useState(DAYS[0]);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) api<Department[]>("/departments").then(setDeps, (e) => setError(e.message));
  }, [user]);

  useEffect(() => {
    setSlot(null);
    setSlots(null);
    if (doctor) api<{ slots: Slot[] }>(`/doctors/${doctor.id}/slots?day=${day}`).then((r) => setSlots(r.slots), (e) => setError(e.message));
  }, [doctor, day]);

  async function confirm() {
    if (!doctor || !slot) return;
    setBusy(true);
    setError("");
    try {
      await api("/appointments", { doctorId: doctor.id, day, slot: slot.slot, reason });
      location.href = "/patient/";
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!user) return null;
  const dep = deps.find((d) => d.id === depId);
  const free = slots?.filter((s) => s.free) ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <PageTitle title="Book an OPD token" sub="Choose a department, doctor and time." />

        <Card>
          <h2 className="mb-3 font-semibold">1. Department</h2>
          <div className="flex flex-wrap gap-2">
            {deps.map((d) => (
              <button
                key={d.id}
                className={chip(d.id === depId)}
                onClick={() => {
                  setDepId(d.id);
                  setDoctor(d.doctors.length === 1 ? d.doctors[0] : null);
                }}
              >
                {d.name}
              </button>
            ))}
          </div>
        </Card>

        {dep && (
          <Card>
            <h2 className="mb-3 font-semibold">2. Doctor</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {dep.doctors.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDoctor(d)}
                  className={`rounded-xl border p-4 text-left transition ${doctor?.id === d.id ? "border-teal-800 ring-4 ring-teal-800/10" : "border-stone-200 hover:border-stone-400"}`}
                >
                  <span className="block font-semibold">{d.name}</span>
                  <span className="block text-sm text-stone-500">{d.qualification}</span>
                  <span className="mt-2 block text-sm text-stone-600">
                    OPD {d.opd_start}–{d.opd_end} · ₹{d.fee}
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}

        {doctor && (
          <Card>
            <h2 className="mb-3 font-semibold">3. Day and time</h2>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d, i) => (
                <button key={d} className={chip(d === day)} onClick={() => setDay(d)}>
                  {i === 0 ? "Today" : i === 1 ? "Tomorrow" : fmtDay(d)}
                </button>
              ))}
            </div>
            <div className="mt-5">
              {slots === null ? (
                <p className="text-sm text-stone-500">Loading slots…</p>
              ) : free.length === 0 ? (
                <Empty>No free slots on this day. Try another day.</Empty>
              ) : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {free.map((s) => (
                    <button key={s.slot} className={chip(slot?.slot === s.slot)} onClick={() => setSlot(s)}>
                      {s.slot}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Card>
        )}
      </div>

      <Card className="h-fit lg:sticky lg:top-6">
        <h2 className="font-semibold">Your token</h2>
        {doctor && slot ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl bg-teal-50 p-4 text-teal-950">
              <p className="text-sm">Token</p>
              <p className="font-display text-5xl font-semibold">{slot.token}</p>
              <p className="mt-2 text-sm">
                {doctor.name} · {doctor.room}
                <br />
                {fmtDay(day)} at {slot.slot}
              </p>
            </div>
            <Field label="Reason for visit (optional)">
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} className={inputCls} />
            </Field>
            <Alert>{error}</Alert>
            <Button onClick={confirm} disabled={busy} className="w-full">
              <CheckCircle2 size={18} /> {busy ? "Booking…" : `Confirm · pay ₹${doctor.fee} at the hospital`}
            </Button>
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm text-stone-500">Pick a doctor and a time to see your token number.</p>
            <Alert>{error}</Alert>
          </>
        )}
      </Card>
    </div>
  );
}
