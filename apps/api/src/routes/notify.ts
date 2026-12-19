import { Router } from "express";
import { HOSPITAL } from "../config.js";
import { one, q } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { readShare } from "../services/share.js";
import { whatsappLive } from "../services/whatsapp.js";

export const notifyRoutes = Router();

/** WhatsApp outbox. Without Cloud API keys, the desk sends each message from a wa.me link. */
notifyRoutes.get("/messages", auth("reception", "owner"), async (_req, res) => {
  const rows = await q(
    `select id, phone, template, body, status, attempts, error, created_at, sent_at from outbox order by id desc limit 100`,
  );
  res.json({ live: whatsappLive(), messages: rows });
});

notifyRoutes.post("/messages/:id/sent", auth("reception"), async (req, res) => {
  const r = await one("update outbox set status = 'sent', sent_at = now() where id = $1 and status <> 'sent' returning id", [Number(req.params.id)]);
  if (!r) throw new HttpError(409, "Already sent.");
  res.json({ ok: true });
});

function share(token: string) {
  try {
    return readShare(token);
  } catch {
    throw new HttpError(404, "This link has expired. Ask the hospital to send it again.");
  }
}

/** Login-free page behind a WhatsApp link: one visit (prescription, summary, reports) or one discharge summary. */
notifyRoutes.get("/shared/:token", async (req, res) => {
  const s = share(req.params.token);
  if (s.k === "visit") {
    const v = await one(
      `select c.id, a.day, p.name as patient, u.name as doctor, dep.name as department, c.note->>'diagnosis' as diagnosis,
              c.patient_summary, c.follow_up_date,
              coalesce((select json_agg(json_build_object('medicine', i.medicine, 'dose', i.dose, 'frequency', i.frequency,
                                'timing', i.timing, 'duration_days', i.duration_days) order by i.id)
                          from prescription_items i where i.consultation_id = c.id), '[]') as items,
              coalesce((select json_agg(json_build_object('id', l.id, 'test', l.test, 'status', l.status) order by l.id)
                          from lab_orders l where l.consultation_id = c.id), '[]') as labs
         from consultations c join appointments a on a.id = c.appointment_id join users p on p.id = a.patient_id
         join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id join departments dep on dep.id = d.department_id
        where c.id = $1`,
      [s.id],
    );
    if (!v) throw new HttpError(404, "Not found.");
    return res.json({ kind: "visit", hospital: HOSPITAL, ...v });
  }
  const d = await one(
    `select a.id, a.admitted_at, a.discharged_at, a.summary, p.name as patient, p.age, p.gender, u.name as doctor
       from admissions a join users p on p.id = a.patient_id join doctors dr on dr.id = a.doctor_id join users u on u.id = dr.user_id
      where a.id = $1 and a.summary_signed_at is not null`,
    [s.id],
  );
  if (!d) throw new HttpError(404, "Not found.");
  res.json({ kind: "discharge", hospital: HOSPITAL, ...d });
});

notifyRoutes.get("/shared/:token/report/:labId", async (req, res) => {
  const s = share(req.params.token);
  if (s.k !== "visit") throw new HttpError(404, "Not found.");
  const r = await one<{ report_name: string; report_mime: string; report_data: Buffer }>(
    "select report_name, report_mime, report_data from lab_orders where id = $1 and consultation_id = $2 and status = 'reported'",
    [Number(req.params.labId), s.id],
  );
  if (!r) throw new HttpError(404, "Report not ready.");
  res.setHeader("Content-Type", r.report_mime);
  res.setHeader("Content-Disposition", `inline; filename="${r.report_name.replace(/[^\w.-]/g, "_")}"`);
  res.send(r.report_data);
});
