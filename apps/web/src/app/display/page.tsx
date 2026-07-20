"use client";
import { useState } from "react";
import { api, HOSPITAL } from "@/lib/api";
import { usePoll } from "@/lib/useSession";

interface Row {
  id: number;
  doctor: string;
  department: string;
  room: string;
  now_serving: number | null;
  waiting: number[];
}

/** Waiting-hall TV. Shows tokens only, never patient names. */
export default function Display() {
  const [rows, setRows] = useState<Row[]>([]);
  const [clock, setClock] = useState("");
  usePoll(
    () => {
      api<{ doctors: Row[] }>("/queue/display").then((r) => setRows(r.doctors), () => {});
      setClock(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }));
    },
    5_000,
  );
  const active = rows.filter((r) => r.now_serving || r.waiting.length);

  return (
    <div data-fullscreen className="fixed inset-0 overflow-auto bg-stone-950 p-8 text-white">
      <div className="flex items-baseline justify-between">
        <h1 className="font-display text-4xl font-semibold">{HOSPITAL} · OPD</h1>
        <span className="font-mono text-4xl text-teal-300">{clock}</span>
      </div>
      {active.length === 0 ? (
        <p className="mt-24 text-center text-2xl text-stone-400">No patients waiting right now.</p>
      ) : (
        <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {active.map((r) => (
            <div key={r.id} className="rounded-3xl bg-stone-900 p-6 ring-1 ring-stone-800">
              <p className="text-lg font-semibold">{r.doctor}</p>
              <p className="text-stone-400">
                {r.department} · {r.room}
              </p>
              <div className="mt-5 flex items-end justify-between">
                <div>
                  <p className="text-sm uppercase tracking-widest text-teal-300">Now serving</p>
                  <p className="font-display text-7xl font-semibold text-teal-300">{r.now_serving ?? "–"}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm uppercase tracking-widest text-stone-400">Next</p>
                  <p className="font-mono text-2xl text-stone-200">{r.waiting.slice(0, 4).join("  ") || "–"}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
