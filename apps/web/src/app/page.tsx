"use client";
import { ArrowRight, ClipboardList, FileText, Mic, QrCode } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import { api, CITY, HOSPITAL, homeFor, session, type User } from "@/lib/api";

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

const STEPS = [
  [QrCode, "Book a token online", "Pick a doctor and time. You get a token number and a QR code."],
  [ClipboardList, "Scan in at the hospital", "No registration counter. Scan the QR at the kiosk and wait for your token on the screen."],
  [Mic, "The doctor just talks", "Speech is transcribed on the doctor's device and AI drafts the note and prescription for the doctor to sign."],
  [FileText, "Everything on WhatsApp", "Prescription, lab reports and a plain-language summary arrive as a link, plus a reminder before your revisit."],
] as const;

// Seeded demo accounts so reviewers can try every role.
const DEMO = [
  ["Hospital owner (dashboard)", "9000000004"],
  ["Patient", "9000000100"],
  ["Doctor (General Medicine)", "9000000010"],
  ["Reception", "9000000001"],
  ["Pharmacy", "9000000002"],
  ["Lab", "9000000003"],
];

export default function Home() {
  const [deps, setDeps] = useState<Department[]>([]);
  const [error, setError] = useState("");
  const [loggingIn, setLoggingIn] = useState("");

  async function demoLogin(phone: string) {
    setLoggingIn(phone);
    setError("");
    try {
      const r = await api<{ token: string; user: User }>("/auth/login", { phone, password: "demo1234" });
      session.set(r.token, r.user);
      location.href = homeFor[r.user.role];
    } catch (e) {
      setError((e as Error).message);
      setLoggingIn("");
    }
  }

  useEffect(() => {
    api<Department[]>("/departments").then(setDeps, () => setError("Starting the server. This can take up to a minute on the free plan, then refresh."));
  }, []);

  return (
    <div className="space-y-16">
      <section className="grid items-center gap-10 pt-4 md:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="mb-4 inline-block rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-900">{CITY}</p>
          <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight text-stone-900 sm:text-6xl">
            Skip the OPD line at {HOSPITAL.split(" ")[0]}.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-stone-600">
            Book your token from home, check in with a QR code, and get your prescription, reports and reminders on your phone.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/book/" className="inline-flex items-center gap-2 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900">
              Book an OPD token <ArrowRight size={18} />
            </Link>
            <Link href="/display/" className="rounded-xl border border-stone-300 bg-white px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50">
              See live queue
            </Link>
          </div>
        </div>
        <Card className="p-6">
          <p className="text-sm font-semibold text-stone-500">Try it: tap a role to sign in as them</p>
          <ul className="mt-3 divide-y divide-stone-100">
            {DEMO.map(([role, phone]) => (
              <li key={phone}>
                <button
                  onClick={() => demoLogin(phone)}
                  disabled={!!loggingIn}
                  className="group flex w-full items-center justify-between rounded-lg px-2 py-2.5 text-left text-sm transition hover:bg-teal-50 disabled:opacity-60"
                >
                  <span className="font-medium text-stone-800 group-hover:text-teal-900">{role}</span>
                  <span className="flex items-center gap-2">
                    <code className="font-mono text-stone-500">{phone}</code>
                    <ArrowRight size={15} className="text-stone-400 transition group-hover:translate-x-0.5 group-hover:text-teal-800" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-stone-500">{loggingIn ? "Signing in…" : "Password for all demo accounts: demo1234"}</p>
        </Card>
      </section>

      <section>
        <h2 className="font-display text-3xl font-semibold tracking-tight">How a visit works</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([Icon, title, body], i) => (
            <li key={title}>
              <Card className="h-full">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-teal-50 text-teal-800">
                    <Icon size={20} />
                  </span>
                  <span className="text-sm font-semibold text-stone-400">Step {i + 1}</span>
                </div>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-stone-600">{body}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2 className="font-display text-3xl font-semibold tracking-tight">Departments and OPD timings</h2>
        {error && <p className="mt-4 text-stone-600">{error}</p>}
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {deps.map((d) => (
            <Card key={d.id}>
              <h3 className="font-semibold text-teal-900">{d.name}</h3>
              <ul className="mt-3 space-y-3">
                {d.doctors.map((doc) => (
                  <li key={doc.id} className="flex items-start justify-between gap-3 text-sm">
                    <span>
                      <span className="block font-medium text-stone-900">{doc.name}</span>
                      <span className="text-stone-500">
                        {doc.qualification} · {doc.room}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-stone-600">
                      {doc.opd_start}–{doc.opd_end}
                      <span className="block text-stone-400">₹{doc.fee}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
