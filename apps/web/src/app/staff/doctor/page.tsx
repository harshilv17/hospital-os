"use client";
import { AlertTriangle, FileText, PhoneCall, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Recorder } from "@/components/Recorder";
import { Alert, Button, Card, Empty, Field, PageTitle, Status, inputBase, inputCls } from "@/components/ui";
import { api, fmtDay, openFile } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface QueueRow {
  id: number;
  token: number;
  slot: string;
  status: string;
  reason: string;
  patient_id: number;
  patient: string;
  age: number | null;
  gender: string | null;
}
interface Med {
  medicine: string;
  dose: string;
  frequency: string;
  timing: string;
  durationDays: number;
}
interface Note {
  subjective: string;
  objective: string;
  assessment: string;
  diagnosis: string;
  plan: string;
  medicines: Med[];
  labTests: string[];
  followUpDays: number | null;
  patientSummary: string;
}
interface Visit {
  id: number;
  day: string;
  doctor: string;
  note: { diagnosis: string; plan: string };
  items: { medicine: string; dose: string; frequency: string; duration_days: number }[];
  labs: { id: number; test: string; status: string }[];
}

const EMPTY: Note = { subjective: "", objective: "", assessment: "", diagnosis: "", plan: "", medicines: [], labTests: [], followUpDays: null, patientSummary: "" };
const SOAP: [keyof Note, string][] = [
  ["subjective", "Complaints and history"],
  ["objective", "Examination and vitals"],
  ["assessment", "Assessment"],
  ["plan", "Plan and advice"],
];

function Consult({ row, onDone }: { row: QueueRow; onDone: () => void }) {
  const [history, setHistory] = useState<Visit[] | null>(null);
  const [transcript, setTranscript] = useState("");
  const [lang, setLang] = useState<"English" | "Hindi">("English");
  const [note, setNote] = useState<Note>(EMPTY);
  const [flags, setFlags] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "draft" | "sign">("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ visits: Visit[] }>(`/patients/${row.patient_id}/record`).then((r) => setHistory(r.visits), (e) => setError(e.message));
  }, [row.patient_id]);

  const set = <K extends keyof Note>(k: K, v: Note[K]) => setNote((n) => ({ ...n, [k]: v }));
  const setMed = (i: number, k: keyof Med, v: string) =>
    set("medicines", note.medicines.map((m, j) => (j === i ? { ...m, [k]: k === "durationDays" ? Number(v) || 0 : v } : m)));

  async function draft() {
    setBusy("draft");
    setError("");
    try {
      const r = await api<{ note: Note; flags: string[] }>("/scribe/draft", { appointmentId: row.id, transcript, language: lang });
      setNote(r.note);
      setFlags(r.flags);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  }

  async function sign() {
    setBusy("sign");
    setError("");
    try {
      const { medicines, labTests, followUpDays, patientSummary, ...soap } = note;
      await api("/consultations", {
        appointmentId: row.id,
        transcript,
        note: soap,
        patientSummary,
        followUpDays: followUpDays || null,
        medicines: medicines.filter((m) => m.medicine.trim()).map((m) => ({ ...m, durationDays: Math.max(1, m.durationDays) })),
        labTests: labTests.filter(Boolean),
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold">
            {row.patient}
            <span className="ml-2 text-base font-normal text-stone-500">
              {[row.age && `${row.age} y`, row.gender].filter(Boolean).join(" · ")}
            </span>
          </h2>
          <span className="text-sm text-stone-500">Token {row.token}</span>
        </div>
        {row.reason && <p className="mt-1 text-stone-600">Reason: {row.reason}</p>}
        <div className="mt-4">
          <p className="mb-2 text-sm font-semibold text-stone-500">Past visits</p>
          {history === null ? (
            <p className="text-sm text-stone-400">Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-stone-500">First visit.</p>
          ) : (
            <ul className="space-y-2">
              {history.map((v) => (
                <li key={v.id} className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-sm">
                  <span className="font-medium">{v.note.diagnosis || "Consultation"}</span>
                  <span className="text-stone-500"> · {fmtDay(v.day)} · {v.doctor}</span>
                  {v.items.length > 0 && <p className="text-stone-600">{v.items.map((i) => `${i.medicine} ${i.dose} ${i.frequency}`).join(", ")}</p>}
                  {v.labs.map((l) =>
                    l.status === "reported" ? (
                      <button key={l.id} onClick={() => openFile(`/reports/${l.id}`)} className="mr-3 inline-flex items-center gap-1 font-medium text-teal-800 hover:underline">
                        <FileText size={13} /> {l.test}
                      </button>
                    ) : (
                      <span key={l.id} className="mr-3 text-stone-500">{l.test} (pending)</span>
                    ),
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <Card className="space-y-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <Sparkles size={18} className="text-teal-700" /> AI scribe
        </h3>
        <Recorder onText={(t) => setTranscript((prev) => (prev ? `${prev} ${t}` : t))} />
        <Field label="Transcript" hint="Edit anything the speech model misheard, or type notes directly.">
          <textarea value={transcript} onChange={(e) => setTranscript(e.target.value)} rows={5} className={inputCls} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <select value={lang} onChange={(e) => setLang(e.target.value as "English" | "Hindi")} className={`${inputBase} w-auto`} aria-label="Patient summary language">
            <option value="English">Patient summary in English</option>
            <option value="Hindi">Patient summary in Hindi</option>
          </select>
          <Button onClick={draft} disabled={transcript.trim().length < 10 || !!busy}>
            <Sparkles size={16} /> {busy === "draft" ? "Writing note…" : "Write note from transcript"}
          </Button>
        </div>
        {flags.length > 0 && (
          <Alert tone="warn">
            <AlertTriangle size={14} className="mr-1 inline" />
            Not found in the transcript, please check before signing: <b>{flags.join(", ")}</b>
          </Alert>
        )}
      </Card>

      <Card className="space-y-4">
        <h3 className="font-semibold">Clinical note</h3>
        <Field label="Diagnosis">
          <input value={note.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} className={inputCls} />
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          {SOAP.map(([k, label]) => (
            <Field key={k} label={label}>
              <textarea value={note[k] as string} onChange={(e) => set(k, e.target.value)} rows={3} className={inputCls} />
            </Field>
          ))}
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-stone-700">Prescription</p>
          <div className="space-y-2">
            {note.medicines.map((m, i) => (
              <div key={i} className={`grid grid-cols-2 gap-2 rounded-xl p-2 sm:grid-cols-[2fr_1fr_1fr_1.3fr_80px_40px] ${flags.includes(m.medicine) ? "bg-amber-50" : "bg-stone-50"}`}>
                <input value={m.medicine} onChange={(e) => setMed(i, "medicine", e.target.value)} placeholder="Medicine" aria-label="Medicine" className={inputCls} />
                <input value={m.dose} onChange={(e) => setMed(i, "dose", e.target.value)} placeholder="Dose" aria-label="Dose" className={inputCls} />
                <input value={m.frequency} onChange={(e) => setMed(i, "frequency", e.target.value)} placeholder="1-0-1" aria-label="Frequency" className={inputCls} />
                <input value={m.timing} onChange={(e) => setMed(i, "timing", e.target.value)} placeholder="after food" aria-label="Timing" className={inputCls} />
                <input value={m.durationDays || ""} onChange={(e) => setMed(i, "durationDays", e.target.value)} placeholder="Days" inputMode="numeric" aria-label="Days" className={inputCls} />
                <button onClick={() => set("medicines", note.medicines.filter((_, j) => j !== i))} className="grid place-items-center rounded-lg text-stone-400 hover:text-red-700" aria-label="Remove medicine">
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          <Button variant="ghost" className="mt-2" onClick={() => set("medicines", [...note.medicines, { medicine: "", dose: "", frequency: "", timing: "", durationDays: 5 }])}>
            <Plus size={15} /> Add medicine
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
          <Field label="Lab tests" hint="Comma separated. Orders go to the lab when you sign.">
            <input value={note.labTests.join(", ")} onChange={(e) => set("labTests", e.target.value.split(",").map((s) => s.trimStart()))} className={inputCls} />
          </Field>
          <Field label="Revisit after (days)">
            <input value={note.followUpDays ?? ""} onChange={(e) => set("followUpDays", Number(e.target.value) || null)} inputMode="numeric" className={inputCls} />
          </Field>
        </div>
        <Field label="Summary for the patient" hint="Shown in the patient's account in simple words.">
          <textarea value={note.patientSummary} onChange={(e) => set("patientSummary", e.target.value)} rows={3} className={inputCls} />
        </Field>
        <Alert>{error}</Alert>
        <Button onClick={sign} disabled={!!busy || !note.diagnosis.trim()} className="w-full py-3">
          {busy === "sign" ? "Signing…" : "Sign and send to patient, pharmacy and lab"}
        </Button>
      </Card>
    </div>
  );
}

export default function DoctorOPD() {
  const user = useSession("doctor");
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [active, setActive] = useState<QueueRow | null>(null);
  const [error, setError] = useState("");

  const load = () => user && api<QueueRow[]>("/queue/today").then(setRows, (e) => setError(e.message));
  usePoll(load, 10_000, [user]);

  async function call(r: QueueRow) {
    setError("");
    try {
      await api(`/appointments/${r.id}/call`, {});
      setActive({ ...r, status: "in_consult" });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!user) return null;
  const waiting = rows.filter((r) => r.status === "checked_in");
  const inRoom = rows.find((r) => r.status === "in_consult");
  const current = active ?? inRoom ?? null;

  return (
    <div>
      <PageTitle
        title={`Today's OPD · ${user.name}`}
        sub={`${waiting.length} waiting · ${rows.filter((r) => r.status === "completed").length} seen`}
        right={
          waiting[0] &&
          !current && (
            <Button onClick={() => call(waiting[0])}>
              <PhoneCall size={16} /> Call next: token {waiting[0].token}
            </Button>
          )
        }
      />
      <Alert>{error}</Alert>
      <div className="mt-4 grid gap-6 lg:grid-cols-[300px_1fr]">
        <Card className="h-fit p-0">
          {rows.length === 0 ? (
            <div className="p-4">
              <Empty>No patients today yet.</Empty>
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {rows.map((r) => (
                <li key={r.id} className={`flex items-center gap-3 px-4 py-3 ${current?.id === r.id ? "bg-teal-50" : ""}`}>
                  <span className="w-9 font-display text-xl font-semibold">{r.token}</span>
                  <span className="flex-1 text-sm">
                    <span className="block font-medium">{r.patient}</span>
                    <span className="text-stone-500">{r.slot}</span>
                  </span>
                  {r.status === "checked_in" && !current ? (
                    <Button variant="soft" className="px-3 py-1.5" onClick={() => call(r)}>
                      Call
                    </Button>
                  ) : (
                    <Status status={r.status} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        {current ? (
          <Consult
            key={current.id}
            row={current}
            onDone={() => {
              setActive(null);
              setRows((rs) => rs.map((x) => (x.id === current.id ? { ...x, status: "completed" } : x)));
              load();
            }}
          />
        ) : (
          <Empty>Call the next patient to start a consultation.</Empty>
        )}
      </div>
    </div>
  );
}
