"use client";
import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface Msg {
  id: number;
  phone: string;
  template: string;
  body: string;
  status: "pending" | "sent" | "failed";
  attempts: number;
  error: string | null;
  created_at: string;
  sent_at: string | null;
}

const KIND: Record<string, string> = {
  hos_booked: "Booking",
  hos_visit: "Prescription",
  hos_report: "Lab report",
  hos_followup: "Follow-up",
  hos_discharge: "Discharge",
};
const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

export default function Messages() {
  const user = useSession("reception", "owner");
  const [data, setData] = useState<{ live: boolean; messages: Msg[] } | null>(null);
  const [error, setError] = useState("");
  const load = () => user && api("/messages").then(setData, (e) => setError(e.message));
  usePoll(load, 10_000, [user]);

  async function sendByHand(m: Msg) {
    // Opens WhatsApp with the message typed in; the desk presses send, then we record it.
    window.open(`https://wa.me/91${m.phone}?text=${encodeURIComponent(m.body)}`, "_blank");
    try {
      await api(`/messages/${m.id}/sent`, {});
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!user || !data) return null;
  const pending = data.messages.filter((m) => m.status !== "sent");
  return (
    <div>
      <PageTitle
        title="WhatsApp"
        sub={
          data.live
            ? "Sent automatically through the WhatsApp Business API."
            : `${pending.length} to send. WhatsApp API is not connected, so each message opens in WhatsApp for the desk to send.`
        }
      />
      <Alert>{error}</Alert>
      {data.messages.length === 0 ? (
        <Empty>No messages yet. Bookings, prescriptions, lab reports, follow-ups and discharges queue a message here.</Empty>
      ) : (
        <Card className="divide-y divide-stone-100 p-0">
          {data.messages.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className="w-24 shrink-0 font-semibold">{KIND[m.template] ?? m.template}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-stone-500">
                  {m.phone} · {time(m.created_at)}
                </span>
                <span className="block break-words">{m.body}</span>
                {m.error && <span className="block text-xs text-red-700">{m.error}</span>}
              </span>
              {m.status === "sent" ? (
                <span className="text-xs font-semibold text-teal-800">Sent {m.sent_at && time(m.sent_at)}</span>
              ) : user.role === "reception" && !data.live ? (
                <Button variant="soft" onClick={() => sendByHand(m)}>
                  <MessageCircle size={15} /> Send
                </Button>
              ) : (
                <span className={`text-xs font-semibold ${m.status === "failed" ? "text-red-700" : "text-amber-800"}`}>
                  {m.status === "failed" ? `Failed after ${m.attempts} tries` : "Queued"}
                </span>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
