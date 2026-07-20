"use client";
import { FileText, Upload } from "lucide-react";
import { useState } from "react";
import { Alert, Card, Empty, PageTitle, Status } from "@/components/ui";
import { api, openFile } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface Order {
  id: number;
  test: string;
  status: string;
  report_name: string | null;
  signed_at: string;
  patient: string;
  age: number | null;
  gender: string | null;
  doctor: string;
}

const MAX_BYTES = 5 * 1024 * 1024;

const toBase64 = (f: File) =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = fail;
    r.readAsDataURL(f);
  });

export default function Lab() {
  const user = useSession("lab");
  const [rows, setRows] = useState<Order[]>([]);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  const load = () => user && api<Order[]>("/lab/orders").then(setRows, (e) => setError(e.message));
  usePoll(load, 15_000, [user]);

  async function upload(id: number, file?: File) {
    if (!file) return;
    setError("");
    if (file.size > MAX_BYTES) return setError("Report must be under 5 MB.");
    setBusy(id);
    try {
      await api(`/lab/orders/${id}/report`, { fileName: file.name, mime: file.type, dataBase64: await toBase64(file) });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(0);
  }

  if (!user) return null;
  return (
    <div>
      <PageTitle title="Lab orders" sub="Upload a report and it reaches the patient and their doctor instantly." />
      <Alert>{error}</Alert>
      {rows.length === 0 ? (
        <Empty>No pending lab orders.</Empty>
      ) : (
        <Card className="mt-4 p-0">
          <ul className="divide-y divide-stone-100">
            {rows.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="flex-1">
                  <p className="font-semibold">{o.test}</p>
                  <p className="text-sm text-stone-500">
                    {o.patient}
                    {o.age ? `, ${o.age} y` : ""} · ordered by {o.doctor}
                  </p>
                </div>
                <Status status={o.status} />
                {o.status === "reported" ? (
                  <button onClick={() => openFile(`/reports/${o.id}`)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-800 hover:underline">
                    <FileText size={15} /> {o.report_name}
                  </button>
                ) : (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-900">
                    <Upload size={15} /> {busy === o.id ? "Uploading…" : "Upload report"}
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      className="sr-only"
                      disabled={busy === o.id}
                      onChange={(e) => upload(o.id, e.target.files?.[0])}
                    />
                  </label>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
