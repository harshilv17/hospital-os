"use client";
import { FileText, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Status } from "@/components/ui";
import { API, fmtDay } from "@/lib/api";

interface Visit {
  kind: "visit";
  hospital: string;
  day: string;
  patient: string;
  doctor: string;
  department: string;
  diagnosis: string;
  patient_summary: string;
  follow_up_date: string | null;
  items: { medicine: string; dose: string; frequency: string; timing: string; duration_days: number }[];
  labs: { id: number; test: string; status: string }[];
}
interface Discharge {
  kind: "discharge";
  hospital: string;
  patient: string;
  age: number | null;
  gender: string | null;
  doctor: string;
  admitted_at: string;
  discharged_at: string | null;
  summary: {
    diagnosis: string;
    presentingComplaints: string;
    hospitalCourse: string;
    investigations: string;
    conditionAtDischarge: string;
    medicines: { medicine: string; dose: string; frequency: string; timing: string; durationDays: number }[];
    advice: string;
    followUpDays: number | null;
  };
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function Meds({ items }: { items: { medicine: string; dose: string; frequency: string; timing: string; days: number }[] }) {
  if (!items.length) return null;
  return (
    <section>
      <h2 className="mb-2 font-semibold">Medicines</h2>
      <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 text-sm">
        {items.map((m, i) => (
          <li key={i} className="flex justify-between gap-3 px-3 py-2.5">
            <span>
              <b>{m.medicine}</b> {m.dose}
            </span>
            <span className="text-right text-stone-600">
              {m.frequency} {m.timing && `· ${m.timing}`} · {m.days} days
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-stone-500">1-0-1 means morning, afternoon, night: 1 = take, 0 = skip.</p>
    </section>
  );
}

/** Opened from a WhatsApp link, without signing in. The link itself is the key. */
export default function Shared() {
  const [data, setData] = useState<Visit | Discharge | null>(null);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("t") ?? "";
    setToken(t);
    fetch(`${API}/shared/${encodeURIComponent(t)}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json()).error)))
      .catch(() => setError("Could not load. Check your internet and try again."));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  return (
    <Card className="mx-auto max-w-2xl space-y-5 print:border-0 print:shadow-none">
      <div className="border-b border-stone-200 pb-4">
        <p className="text-sm text-stone-500">{data.hospital}</p>
        <h1 className="font-display text-2xl font-semibold">{data.kind === "visit" ? "Prescription and visit summary" : "Discharge summary"}</h1>
        <p className="mt-1 text-sm text-stone-600">
          {data.patient} ·{" "}
          {data.kind === "visit"
            ? `${data.doctor}, ${data.department} · ${fmtDay(data.day)}`
            : `${data.doctor} · admitted ${date(data.admitted_at)}${data.discharged_at ? `, discharged ${date(data.discharged_at)}` : ""}`}
        </p>
      </div>

      {data.kind === "visit" ? (
        <>
          <section>
            <h2 className="font-semibold">{data.diagnosis}</h2>
            <p className="mt-1 whitespace-pre-line">{data.patient_summary}</p>
          </section>
          <Meds items={data.items.map((m) => ({ ...m, days: m.duration_days }))} />
          {data.labs.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Tests</h2>
              <ul className="space-y-2 text-sm">
                {data.labs.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3">
                    <span>{l.test}</span>
                    {l.status === "reported" ? (
                      <a className="flex items-center gap-1 font-semibold text-teal-800 underline" href={`${API}/shared/${encodeURIComponent(token)}/report/${l.id}`} target="_blank">
                        <FileText size={15} /> Open report
                      </a>
                    ) : (
                      <Status status={l.status} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.follow_up_date && (
            <p className="rounded-xl bg-teal-50 px-3.5 py-2.5 text-sm text-teal-900">Come back on {fmtDay(data.follow_up_date)}.</p>
          )}
        </>
      ) : (
        <>
          <section>
            <h2 className="text-sm text-stone-500">Diagnosis</h2>
            <p className="font-semibold">{data.summary.diagnosis}</p>
          </section>
          {(
            [
              ["Why you were admitted", data.summary.presentingComplaints],
              ["Treatment in hospital", data.summary.hospitalCourse],
              ["Tests", data.summary.investigations],
              ["Condition at discharge", data.summary.conditionAtDischarge],
            ] as const
          ).map(([h, t]) =>
            t ? (
              <section key={h}>
                <h2 className="text-sm text-stone-500">{h}</h2>
                <p className="whitespace-pre-line">{t}</p>
              </section>
            ) : null,
          )}
          <Meds items={data.summary.medicines.map((m) => ({ ...m, days: m.durationDays }))} />
          {data.summary.advice && <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">{data.summary.advice}</p>}
          {data.summary.followUpDays && <p className="text-sm">Review in OPD after {data.summary.followUpDays} days.</p>}
        </>
      )}
      <Button variant="ghost" className="no-print w-full" onClick={() => window.print()}>
        <Printer size={16} /> Print or save as PDF
      </Button>
    </Card>
  );
}
