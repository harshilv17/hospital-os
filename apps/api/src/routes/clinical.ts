import { Router } from "express";
import { z } from "zod";
import { one, q, tx } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { draftNote } from "../services/scribe.js";
import { addDays, nowIST } from "../services/time.js";
import { doctorIdOf } from "./opd.js";

export const clinicalRoutes = Router();

/** Every signed visit of a patient with prescriptions and lab orders (report bytes excluded). */
export async function visitsOf(patientId: number) {
  return q(
    `select c.id, a.day, u.name as doctor, dep.name as department, c.note, c.patient_summary, c.follow_up_date,
            c.dispensed_at, c.transcript,
            coalesce((select json_agg(json_build_object('medicine', i.medicine, 'dose', i.dose, 'frequency', i.frequency,
                              'timing', i.timing, 'duration_days', i.duration_days) order by i.id)
                        from prescription_items i where i.consultation_id = c.id), '[]') as items,
            coalesce((select json_agg(json_build_object('id', l.id, 'test', l.test, 'status', l.status,
                              'report_name', l.report_name, 'reported_at', l.reported_at) order by l.id)
                        from lab_orders l where l.consultation_id = c.id), '[]') as labs
       from consultations c join appointments a on a.id = c.appointment_id
       join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
       join departments dep on dep.id = d.department_id
      where a.patient_id = $1
      order by c.signed_at desc`,
    [patientId],
  );
}

/** A doctor may open a record only for patients booked with them. Every view is logged. */
clinicalRoutes.get("/patients/:id/record", auth("doctor"), async (req, res) => {
  const patientId = Number(req.params.id);
  const doctorId = await doctorIdOf(req.user!.id);
  const linked = await one("select 1 from appointments where patient_id = $1 and doctor_id = $2", [patientId, doctorId]);
  if (!linked) throw new HttpError(403, "This patient has no appointment with you.");
  const patient = await one("select id, name, age, gender, phone from users where id = $1", [patientId]);
  await q("insert into audit_log (actor_id, action, patient_id) values ($1, 'view_record', $2)", [req.user!.id, patientId]);
  res.json({ patient, visits: await visitsOf(patientId) });
});

/** Appointment must be this doctor's and currently in consultation. */
async function ownConsult(appointmentId: number, userId: number) {
  const doctorId = await doctorIdOf(userId);
  const a = await one<{ id: number; patient_id: number }>(
    "select id, patient_id from appointments where id = $1 and doctor_id = $2 and status = 'in_consult'",
    [appointmentId, doctorId],
  );
  if (!a) throw new HttpError(409, "Call this patient in before writing the note.");
  return a;
}

clinicalRoutes.post("/scribe/draft", auth("doctor"), async (req, res) => {
  const b = z
    .object({
      appointmentId: z.number().int(),
      transcript: z.string().trim().min(10, "transcript is too short").max(20_000),
      language: z.enum(["English", "Hindi"]).default("English"),
    })
    .parse(req.body);
  await ownConsult(b.appointmentId, req.user!.id);
  res.json(await draftNote(b.transcript, b.language));
});

const Sign = z.object({
  appointmentId: z.number().int(),
  transcript: z.string().max(20_000).default(""),
  note: z.object({
    subjective: z.string().max(4000),
    objective: z.string().max(4000),
    assessment: z.string().max(4000),
    diagnosis: z.string().max(500),
    plan: z.string().max(4000),
  }),
  patientSummary: z.string().max(4000),
  followUpDays: z.number().int().min(1).max(365).nullable(),
  medicines: z
    .array(
      z.object({
        medicine: z.string().trim().min(1).max(200),
        dose: z.string().max(100),
        frequency: z.string().max(50),
        timing: z.string().max(100),
        durationDays: z.number().int().min(1).max(365),
      }),
    )
    .max(30),
  labTests: z.array(z.string().trim().min(1).max(200)).max(30),
});

/** Doctor signs: the note, prescription and lab orders reach pharmacy, lab and the patient at once. */
clinicalRoutes.post("/consultations", auth("doctor"), async (req, res) => {
  const b = Sign.parse(req.body);
  await ownConsult(b.appointmentId, req.user!.id);
  const followUp = b.followUpDays ? addDays(nowIST().day, b.followUpDays) : null;
  const id = await tx(async (c) => {
    const r = await c.query(
      `insert into consultations (appointment_id, transcript, note, patient_summary, follow_up_date)
       values ($1, $2, $3, $4, $5) returning id`,
      [b.appointmentId, b.transcript, b.note, b.patientSummary, followUp],
    );
    const cid = r.rows[0].id;
    for (const m of b.medicines) {
      await c.query(
        `insert into prescription_items (consultation_id, medicine, dose, frequency, timing, duration_days)
         values ($1, $2, $3, $4, $5, $6)`,
        [cid, m.medicine, m.dose, m.frequency, m.timing, m.durationDays],
      );
    }
    for (const t of b.labTests) await c.query("insert into lab_orders (consultation_id, test) values ($1, $2)", [cid, t]);
    await c.query("update appointments set status = 'completed' where id = $1", [b.appointmentId]);
    return cid;
  });
  res.status(201).json({ id });
});

clinicalRoutes.get("/pharmacy/queue", auth("pharmacy"), async (_req, res) => {
  const rows = await q(
    `select c.id, c.signed_at, c.dispensed_at, p.name as patient, p.phone, u.name as doctor, a.token,
            json_agg(json_build_object('medicine', i.medicine, 'dose', i.dose, 'frequency', i.frequency,
                     'timing', i.timing, 'duration_days', i.duration_days) order by i.id) as items
       from consultations c join appointments a on a.id = c.appointment_id
       join users p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
       join prescription_items i on i.consultation_id = c.id
      where c.signed_at > now() - interval '2 days'
      group by c.id, p.name, p.phone, u.name, a.token
      order by (c.dispensed_at is not null), c.signed_at`,
  );
  res.json(rows);
});

clinicalRoutes.post("/pharmacy/:id/dispense", auth("pharmacy"), async (req, res) => {
  const r = await one("update consultations set dispensed_at = now() where id = $1 and dispensed_at is null returning id", [
    Number(req.params.id),
  ]);
  if (!r) throw new HttpError(409, "Already dispensed.");
  res.json({ ok: true });
});

clinicalRoutes.get("/lab/orders", auth("lab"), async (_req, res) => {
  const rows = await q(
    `select l.id, l.test, l.status, l.report_name, l.reported_at, c.signed_at, p.name as patient, p.age, p.gender,
            u.name as doctor
       from lab_orders l join consultations c on c.id = l.consultation_id
       join appointments a on a.id = c.appointment_id join users p on p.id = a.patient_id
       join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
      where l.status = 'ordered' or l.reported_at > now() - interval '2 days'
      order by (l.status = 'reported'), c.signed_at`,
  );
  res.json(rows);
});

const MAX_REPORT_BYTES = 5 * 1024 * 1024;

clinicalRoutes.post("/lab/orders/:id/report", auth("lab"), async (req, res) => {
  const b = z
    .object({
      fileName: z.string().trim().min(1).max(200),
      mime: z.enum(["application/pdf", "image/png", "image/jpeg"]),
      dataBase64: z.string().min(1),
    })
    .parse(req.body);
  const data = Buffer.from(b.dataBase64, "base64");
  if (data.length > MAX_REPORT_BYTES) throw new HttpError(413, "Report must be under 5 MB.");
  const r = await one(
    `update lab_orders set status = 'reported', report_name = $2, report_mime = $3, report_data = $4, reported_at = now()
      where id = $1 returning id`,
    [Number(req.params.id), b.fileName, b.mime, data],
  );
  if (!r) throw new HttpError(404, "Lab order not found.");
  res.json({ ok: true });
});

/** Report file: the patient it belongs to, their doctor, or the lab. */
clinicalRoutes.get("/reports/:id", auth("patient", "doctor", "lab"), async (req, res) => {
  const r = await one<{ report_name: string; report_mime: string; report_data: Buffer; patient_id: number; doctor_id: number }>(
    `select l.report_name, l.report_mime, l.report_data, a.patient_id, a.doctor_id
       from lab_orders l join consultations c on c.id = l.consultation_id join appointments a on a.id = c.appointment_id
      where l.id = $1 and l.status = 'reported'`,
    [Number(req.params.id)],
  );
  if (!r) throw new HttpError(404, "Report not ready.");
  const u = req.user!;
  if (u.role === "patient" && r.patient_id !== u.id) throw new HttpError(404, "Report not ready.");
  if (u.role === "doctor") {
    const doctorId = await doctorIdOf(u.id);
    const linked = await one("select 1 from appointments where patient_id = $1 and doctor_id = $2", [r.patient_id, doctorId]);
    if (!linked) throw new HttpError(404, "Report not ready.");
  }
  res.setHeader("Content-Type", r.report_mime);
  res.setHeader("Content-Disposition", `inline; filename="${r.report_name.replace(/[^\w.-]/g, "_")}"`);
  res.send(r.report_data);
});
