import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { one, pool, q, tx } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { bedDays, money } from "../services/billing.js";
import { DischargeSummary, draftDischarge } from "../services/scribe.js";
import { shareLink } from "../services/share.js";
import { enqueue } from "../services/whatsapp.js";
import { doctorIdOf } from "./opd.js";

export const ipdRoutes = Router();

/** Bed board: every bed with the patient in it, if any. */
ipdRoutes.get("/ipd/board", auth("reception", "doctor", "owner"), async (req, res) => {
  const me = req.user!.role === "doctor" ? await doctorIdOf(req.user!.id) : null;
  const rows = await q(
    `select w.id as ward_id, w.name as ward, w.daily_rate, b.id as bed_id, b.label,
            a.id as admission_id, a.reason, a.admitted_at, a.summary_signed_at, a.doctor_id = $1 as mine,
            p.name as patient, p.age, p.gender, u.name as doctor
       from wards w join beds b on b.ward_id = w.id
       left join admissions a on a.bed_id = b.id and a.discharged_at is null
       left join users p on p.id = a.patient_id
       left join doctors d on d.id = a.doctor_id left join users u on u.id = d.user_id
      order by w.name, b.label`,
    [me],
  );
  res.json(rows);
});

ipdRoutes.post("/ipd/admissions", auth("reception", "doctor"), async (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(2).max(80),
      phone: z.string().regex(/^[6-9]\d{9}$/),
      age: z.coerce.number().int().min(0).max(120).optional(),
      gender: z.enum(["female", "male", "other"]).optional(),
      doctorId: z.number().int(),
      bedId: z.number().int(),
      reason: z.string().trim().min(3).max(500),
    })
    .parse(req.body);
  const id = await tx(async (c) => {
    const p = await c.query(
      `insert into users (role, name, phone, age, gender) values ('patient', $1, $2, $3, $4)
       on conflict (phone) do update set phone = excluded.phone returning id, role`,
      [b.name, b.phone, b.age ?? null, b.gender ?? null],
    );
    if (p.rows[0].role !== "patient") throw new HttpError(409, "This number belongs to a staff account.");
    const a = await c.query("insert into admissions (patient_id, doctor_id, bed_id, reason) values ($1, $2, $3, $4) returning id", [
      p.rows[0].id,
      b.doctorId,
      b.bedId,
      b.reason,
    ]);
    return a.rows[0].id;
  });
  res.status(201).json({ id });
});

interface AdmissionRow {
  id: number;
  patient_id: number;
  doctor_id: number;
  reason: string;
  admitted_at: Date;
  discharged_at: Date | null;
  summary_signed_at: Date | null;
  ward: string;
  daily_rate: number;
}

/** Open the admission; a doctor only their own patients. */
async function admission(id: number, user: Express.Request["user"], db: Pick<pg.Pool, "query"> = pool) {
  const r = await db.query<AdmissionRow>(
    `select a.id, a.patient_id, a.doctor_id, a.reason, a.admitted_at, a.discharged_at, a.summary_signed_at, w.name as ward, w.daily_rate
       from admissions a join beds b on b.id = a.bed_id join wards w on w.id = b.ward_id where a.id = $1`,
    [id],
  );
  const a = r.rows[0];
  if (!a) throw new HttpError(404, "Admission not found.");
  if (user!.role === "doctor" && a.doctor_id !== (await doctorIdOf(user!.id))) throw new HttpError(403, "This is not your patient.");
  return a;
}

/** Bill lines so far: bed days at the ward rate plus every charge added. */
async function billLines(a: AdmissionRow, db: Pick<pg.Pool, "query"> = pool) {
  const days = bedDays(a.admitted_at, a.discharged_at ?? new Date());
  const charges = await db.query<{ description: string; amount: number }>(
    "select description, amount::float8 as amount from admission_charges where admission_id = $1 order by id",
    [a.id],
  );
  const lines = [
    { description: `${a.ward} bed charges`, qty: days, rate: a.daily_rate, amount: money(days * a.daily_rate) },
    ...charges.rows.map((c) => ({ description: c.description, qty: 1, rate: c.amount, amount: c.amount })),
  ];
  return { lines, total: money(lines.reduce((s, l) => s + l.amount, 0)) };
}

ipdRoutes.get("/ipd/admissions/:id", auth("reception", "doctor", "owner"), async (req, res) => {
  const a = await admission(Number(req.params.id), req.user);
  if (req.user!.role === "doctor") {
    await q("insert into audit_log (actor_id, action, patient_id) values ($1, 'view_admission', $2)", [req.user!.id, a.patient_id]);
  }
  const [detail, notes] = await Promise.all([
    one(
      `select a.id, a.reason, a.admitted_at, a.summary, a.summary_signed_at, a.discharged_at, b.label as bed, w.name as ward,
              p.name as patient, p.age, p.gender, p.phone, u.name as doctor,
              (select id from bills where admission_id = a.id) as bill_id
         from admissions a join beds b on b.id = a.bed_id join wards w on w.id = b.ward_id
         join users p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
        where a.id = $1`,
      [a.id],
    ),
    q(
      `select n.id, n.text, n.at, u.name as author from admission_notes n join users u on u.id = n.author_id
        where n.admission_id = $1 order by n.at`,
      [a.id],
    ),
  ]);
  res.json({ ...detail, notes, bill: await billLines(a) });
});

ipdRoutes.post("/ipd/admissions/:id/notes", auth("doctor"), async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(3).max(4000) }).parse(req.body);
  const a = await admission(Number(req.params.id), req.user);
  if (a.discharged_at) throw new HttpError(409, "Patient has been discharged.");
  await q("insert into admission_notes (admission_id, author_id, text) values ($1, $2, $3)", [a.id, req.user!.id, text]);
  res.status(201).json({ ok: true });
});

ipdRoutes.post("/ipd/admissions/:id/charges", auth("reception"), async (req, res) => {
  const b = z.object({ description: z.string().trim().min(2).max(200), amount: z.number().positive().max(10_000_000) }).parse(req.body);
  const a = await admission(Number(req.params.id), req.user);
  if (a.discharged_at) throw new HttpError(409, "Patient has been discharged.");
  await q("insert into admission_charges (admission_id, description, amount, added_by) values ($1, $2, $3, $4)", [
    a.id,
    b.description,
    b.amount,
    req.user!.id,
  ]);
  res.status(201).json({ ok: true });
});

/** AI drafts the discharge summary from the progress notes; the doctor edits and signs. */
ipdRoutes.post("/ipd/admissions/:id/discharge-draft", auth("doctor"), async (req, res) => {
  const a = await admission(Number(req.params.id), req.user);
  const notes = await q<{ at: string; text: string }>(
    `select to_char(at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') as at, text from admission_notes where admission_id = $1 order by at`,
    [a.id],
  );
  if (notes.length === 0) throw new HttpError(409, "Write at least one progress note first.");
  res.json(await draftDischarge(a.reason, notes, a.patient_id));
});

ipdRoutes.post("/ipd/admissions/:id/summary", auth("doctor"), async (req, res) => {
  const summary = DischargeSummary.parse(req.body.summary);
  const a = await admission(Number(req.params.id), req.user);
  if (a.discharged_at) throw new HttpError(409, "Patient has already left.");
  await q("update admissions set summary = $2, summary_signed_at = now() where id = $1", [a.id, summary]);
  res.json({ ok: true });
});

/** Final bill: only after the doctor signs the summary. Frees the bed and sends the summary on WhatsApp. */
ipdRoutes.post("/ipd/admissions/:id/discharge", auth("reception"), async (req, res) => {
  const { paidBy } = z.object({ paidBy: z.enum(["cash", "upi", "card"]) }).parse(req.body);
  const billId = await tx(async (c) => {
    await c.query("select 1 from admissions where id = $1 for update", [Number(req.params.id)]);
    const a = await admission(Number(req.params.id), req.user, c);
    if (a.discharged_at) throw new HttpError(409, "Already discharged.");
    if (!a.summary_signed_at) throw new HttpError(409, "The doctor has not signed the discharge summary yet.");
    const { lines, total } = await billLines(a, c);
    const p = await c.query("select name, phone from users where id = $1", [a.patient_id]);
    const bill = await c.query(
      `insert into bills (kind, patient_id, patient_name, admission_id, total, gst, paid_by, created_by)
       values ('ipd', $1, $2, $3, $4, 0, $5, $6) returning id`,
      [a.patient_id, p.rows[0].name, a.id, total, paidBy, req.user!.id],
    );
    for (const l of lines) {
      await c.query("insert into bill_items (bill_id, description, qty, rate, amount) values ($1, $2, $3, $4, $5)", [
        bill.rows[0].id,
        l.description,
        l.qty,
        l.rate,
        l.amount,
      ]);
    }
    await c.query("update admissions set discharged_at = now() where id = $1", [a.id]);
    const doc = await c.query("select u.name from doctors d join users u on u.id = d.user_id where d.id = $1", [a.doctor_id]);
    await enqueue(c, p.rows[0].phone, "hos_discharge", [doc.rows[0].name, shareLink({ k: "discharge", id: a.id })], `discharge:${a.id}`);
    return bill.rows[0].id as number;
  });
  res.json({ billId });
});
