"use client";
import { Check } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface Rx {
  id: number;
  signed_at: string;
  dispensed_at: string | null;
  patient: string;
  phone: string;
  doctor: string;
  token: number;
  items: { medicine: string; dose: string; frequency: string; timing: string; duration_days: number }[];
}

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

export default function Pharmacy() {
  const user = useSession("pharmacy");
  const [rows, setRows] = useState<Rx[]>([]);
  const [error, setError] = useState("");
  const load = () => user && api<Rx[]>("/pharmacy/queue").then(setRows, (e) => setError(e.message));
  usePoll(load, 10_000, [user]);

  async function dispense(id: number) {
    try {
      await api(`/pharmacy/${id}/dispense`, {});
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!user) return null;
  const pending = rows.filter((r) => !r.dispensed_at);
  return (
    <div>
      <PageTitle title="Prescriptions" sub={`${pending.length} to dispense. They arrive here as soon as the doctor signs.`} />
      <Alert>{error}</Alert>
      {rows.length === 0 ? (
        <Empty>No prescriptions in the last two days.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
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
                </p>
              ) : (
                <Button className="mt-3 w-full" onClick={() => dispense(r.id)}>
                  Mark dispensed
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
