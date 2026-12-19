import type pg from "pg";
import { pool, q } from "../db/index.js";

/**
 * WhatsApp Business templates. Register each one in Meta Business Manager (category: Utility,
 * language: English) with exactly this body; {{n}} are the parameters.
 */
export const TEMPLATES = {
  hos_booked: "Your OPD token {{1}} with {{2}} on {{3}} is confirmed. Check-in code: {{4}}. Scan the QR in the app at the kiosk when you arrive.",
  hos_visit: "Your prescription and visit summary from {{1}} are ready. Open: {{2}}",
  hos_report: "Your {{1}} report is ready. Open: {{2}}",
  hos_followup: "Reminder: your follow-up visit with {{1}} is due on {{2}}. Book your OPD token: {{3}}",
  hos_discharge: "Your discharge summary from {{1}} is ready. Open: {{2}}",
} as const;
export type Template = keyof typeof TEMPLATES;

export const render = (t: Template, params: string[]) => TEMPLATES[t].replace(/\{\{(\d)\}\}/g, (_, n) => params[Number(n) - 1] ?? "");

export const whatsappLive = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);

/** Queue a message. Pass the transaction client so the message exists only if the event commits. */
export async function enqueue(
  db: Pick<pg.PoolClient, "query"> | pg.Pool,
  phone: string,
  template: Template,
  params: (string | number)[],
  dedupe?: string,
) {
  const p = params.map(String);
  await db.query(
    `insert into outbox (phone, template, params, body, dedupe) values ($1, $2, $3, $4, $5) on conflict (dedupe) do nothing`,
    [phone, template, JSON.stringify(p), render(template, p), dedupe ?? null],
  );
}

async function sendCloud(phone: string, template: string, params: string[]) {
  const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: `91${phone}`,
      type: "template",
      template: {
        name: template,
        language: { code: "en" },
        components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`whatsapp ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

const MAX_ATTEMPTS = 5;

// ponytail: retries every tick with no backoff; add next_at if Meta rate limits bite.
export async function flushOutbox() {
  const batch = await q<{ id: number; phone: string; template: string; params: string[]; attempts: number }>(
    `update outbox set attempts = attempts + 1
      where id in (select id from outbox where status = 'pending' order by id limit 20 for update skip locked)
      returning id, phone, template, params, attempts`,
  );
  for (const m of batch) {
    try {
      await sendCloud(m.phone, m.template, m.params);
      await pool.query("update outbox set status = 'sent', sent_at = now(), error = null where id = $1", [m.id]);
    } catch (e) {
      const failed = m.attempts >= MAX_ATTEMPTS;
      await pool.query("update outbox set status = $2, error = $3 where id = $1", [m.id, failed ? "failed" : "pending", String(e).slice(0, 500)]);
    }
  }
}

/** Day before a follow-up, remind patients who have not already booked with that doctor. */
export async function sweepFollowups(tomorrow: string, bookUrl: string) {
  const due = await q<{ id: number; phone: string; doctor: string }>(
    `select c.id, p.phone, u.name as doctor
       from consultations c join appointments a on a.id = c.appointment_id join users p on p.id = a.patient_id
       join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
      where c.follow_up_date = $1
        and not exists (select 1 from appointments x where x.patient_id = a.patient_id and x.doctor_id = a.doctor_id
                         and x.day > a.day and x.status <> 'cancelled')`,
    [tomorrow],
  );
  for (const r of due) await enqueue(pool, r.phone, "hos_followup", [r.doctor, tomorrow, bookUrl], `followup:${r.id}`);
}
