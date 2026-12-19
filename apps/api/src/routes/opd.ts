import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { one, pool, q, tx } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { checkinCode } from "../services/auth.js";
import { opdSlots, tokenFor } from "../services/slots.js";
import { addDays, nowIST } from "../services/time.js";
import { enqueue } from "../services/whatsapp.js";

export const opdRoutes = Router();

const BOOKING_WINDOW_DAYS = 7;
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Slot = z.string().regex(/^\d{2}:\d{2}$/);

interface DoctorRow {
  id: number;
  name: string;
  department: string;
  room: string;
  opd_start: string;
  opd_end: string;
  slot_minutes: number;
}
const DOCTOR_SQL = `select d.id, u.name, dep.name as department, d.room, d.qualification, d.fee,
         to_char(d.opd_start, 'HH24:MI') as opd_start, to_char(d.opd_end, 'HH24:MI') as opd_end, d.slot_minutes
    from doctors d join users u on u.id = d.user_id join departments dep on dep.id = d.department_id`;

async function getDoctor(id: number) {
  const d = await one<DoctorRow>(`${DOCTOR_SQL} where d.id = $1`, [id]);
  if (!d) throw new HttpError(404, "Doctor not found.");
  return d;
}

export async function doctorIdOf(userId: number): Promise<number> {
  const d = await one<{ id: number }>("select id from doctors where user_id = $1", [userId]);
  if (!d) throw new HttpError(403, "No doctor profile for this login.");
  return d.id;
}

/** Slots with whether each is free; past slots today are never free. */
async function slotBoard(doc: DoctorRow, day: string) {
  const taken = new Set(
    (
      await q<{ slot: string }>(
        `select to_char(slot, 'HH24:MI') as slot from appointments where doctor_id = $1 and day = $2 and status <> 'cancelled'`,
        [doc.id, day],
      )
    ).map((r) => r.slot),
  );
  const now = nowIST();
  return opdSlots(doc.opd_start, doc.opd_end, doc.slot_minutes).map((slot) => ({
    slot,
    token: tokenFor(slot, doc.opd_start, doc.slot_minutes),
    free: !taken.has(slot) && !(day === now.day && slot <= now.time),
  }));
}

opdRoutes.get("/departments", async (_req, res) => {
  const doctors = await q(`${DOCTOR_SQL} order by dep.name, u.name`);
  const departments = await q<{ id: number; name: string }>("select id, name from departments order by name");
  res.json(departments.map((dep) => ({ ...dep, doctors: doctors.filter((d) => d.department === dep.name) })));
});

opdRoutes.get("/doctors/:id/slots", async (req, res) => {
  const day = Day.parse(req.query.day);
  const today = nowIST().day;
  if (day < today || day > addDays(today, BOOKING_WINDOW_DAYS)) throw new HttpError(400, "Pick a date within the next week.");
  res.json({ slots: await slotBoard(await getDoctor(Number(req.params.id)), day) });
});

opdRoutes.post("/appointments", auth("patient"), async (req, res) => {
  const b = z
    .object({ doctorId: z.number().int(), day: Day, slot: Slot, reason: z.string().trim().max(300).default("") })
    .parse(req.body);
  const doc = await getDoctor(b.doctorId);
  const today = nowIST().day;
  if (b.day < today || b.day > addDays(today, BOOKING_WINDOW_DAYS)) throw new HttpError(400, "Pick a date within the next week.");
  const s = (await slotBoard(doc, b.day)).find((x) => x.slot === b.slot);
  if (!s?.free) throw new HttpError(409, "That slot is not available. Please pick another.");
  const dup = await one(
    `select 1 from appointments where patient_id = $1 and doctor_id = $2 and day = $3 and status in ('booked','checked_in','in_consult')`,
    [req.user!.id, doc.id, b.day],
  );
  if (dup) throw new HttpError(409, "You already have a token with this doctor that day.");
  const appt = await one(
    `insert into appointments (patient_id, doctor_id, day, slot, token, reason, checkin_code)
     values ($1, $2, $3, $4, $5, $6, $7) returning id, token, checkin_code`,
    [req.user!.id, doc.id, b.day, b.slot, s.token, b.reason, checkinCode()],
  );
  const me = await one<{ phone: string }>("select phone from users where id = $1", [req.user!.id]);
  await enqueue(pool, me!.phone, "hos_booked", [appt.token, doc.name, `${b.day} ${b.slot}`, appt.checkin_code], `booked:${appt.id}`);
  res.status(201).json(appt);
});

/** Reception registers a walk-in: next free slot today, already checked in. */
opdRoutes.post("/appointments/walk-in", auth("reception"), async (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(2).max(80),
      phone: z.string().regex(/^[6-9]\d{9}$/),
      age: z.coerce.number().int().min(0).max(120).optional(),
      gender: z.enum(["female", "male", "other"]).optional(),
      doctorId: z.number().int(),
      reason: z.string().trim().max(300).default(""),
    })
    .parse(req.body);
  const doc = await getDoctor(b.doctorId);
  const day = nowIST().day;
  const s = (await slotBoard(doc, day)).find((x) => x.free);
  if (!s) throw new HttpError(409, "No OPD slots left today for this doctor.");
  const appt = await tx(async (c) => {
    const patient = await c.query(
      `insert into users (role, name, phone, age, gender) values ('patient', $1, $2, $3, $4)
       on conflict (phone) do update set phone = excluded.phone
       returning id, role`,
      [b.name, b.phone, b.age ?? null, b.gender ?? null],
    );
    if (patient.rows[0].role !== "patient") throw new HttpError(409, "This number belongs to a staff account.");
    const r = await c.query(
      `insert into appointments (patient_id, doctor_id, day, slot, token, reason, checkin_code, status, checked_in_at)
       values ($1, $2, $3, $4, $5, $6, $7, 'checked_in', now()) returning id, token`,
      [patient.rows[0].id, doc.id, day, s.slot, s.token, b.reason, checkinCode()],
    );
    return r.rows[0];
  });
  res.status(201).json(appt);
});

/** Position in the doctor's queue today: tokens checked in before yours and still waiting. */
const QUEUE_COLS = `
  (select max(x.token) from appointments x where x.doctor_id = a.doctor_id and x.day = a.day and x.status in ('in_consult','completed')) as now_serving,
  (select count(*)::int from appointments x where x.doctor_id = a.doctor_id and x.day = a.day and x.status = 'checked_in' and x.token < a.token) as ahead`;

opdRoutes.get("/appointments/mine", auth("patient"), async (req, res) => {
  const rows = await q(
    `select a.id, a.day, to_char(a.slot, 'HH24:MI') as slot, a.token, a.status, a.reason, a.checkin_code,
            a.paid_at, d.fee, u.name as doctor, dep.name as department, d.room, ${QUEUE_COLS}
       from appointments a join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
       join departments dep on dep.id = d.department_id
      where a.patient_id = $1 and a.day >= $2
      order by a.day, a.slot`,
    [req.user!.id, addDays(nowIST().day, -30)],
  );
  res.json(rows);
});

opdRoutes.post("/appointments/:id/cancel", auth("patient"), async (req, res) => {
  const r = await one(
    `update appointments set status = 'cancelled' where id = $1 and patient_id = $2 and status = 'booked' returning id`,
    [Number(req.params.id), req.user!.id],
  );
  if (!r) throw new HttpError(409, "This token can no longer be cancelled.");
  res.json({ ok: true });
});

// Public kiosk: rate-limited so codes cannot be guessed.
const kioskLimit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false });

opdRoutes.post("/checkin", kioskLimit, async (req, res) => {
  const { code } = z.object({ code: z.string().trim().toUpperCase().length(8) }).parse(req.body);
  const a = await one(
    `update appointments a set status = 'checked_in', checked_in_at = now()
       from doctors d join users u on u.id = d.user_id
      where a.checkin_code = $1 and a.day = $2 and a.status = 'booked' and a.paid_at is not null and d.id = a.doctor_id
      returning a.id, a.token, u.name as doctor, d.room`,
    [code, nowIST().day],
  );
  if (!a) {
    const seen = await one<{ status: string; day: string; paid_at: string | null }>(
      "select status, day, paid_at from appointments where checkin_code = $1",
      [code],
    );
    if (!seen) throw new HttpError(404, "Code not found. Please check it or ask at the desk.");
    if (seen.status === "checked_in") throw new HttpError(409, "You are already checked in.");
    if (seen.status === "booked" && !seen.paid_at) throw new HttpError(402, "Please pay the consultation fee in the app or at the desk first.");
    throw new HttpError(409, seen.day === nowIST().day ? "This token is not active." : `This token is for ${seen.day}, not today.`);
  }
  const pos = await one(`select ${QUEUE_COLS} from appointments a where a.id = $1`, [a.id]);
  res.json({ ...a, ...pos });
});

/** TV screen in the waiting hall. Tokens only, never names. */
opdRoutes.get("/queue/display", async (_req, res) => {
  const day = nowIST().day;
  const rows = await q(
    `select d.id, u.name as doctor, dep.name as department, d.room,
            coalesce(max(a.token) filter (where a.status = 'in_consult'),
                     max(a.token) filter (where a.status = 'completed')) as now_serving,
            coalesce(array_agg(a.token order by a.token) filter (where a.status = 'checked_in'), '{}') as waiting
       from doctors d join users u on u.id = d.user_id join departments dep on dep.id = d.department_id
       left join appointments a on a.doctor_id = d.id and a.day = $1
      group by d.id, u.name, dep.name, d.room
      order by dep.name, u.name`,
    [day],
  );
  res.json({ day, doctors: rows });
});

/** Today's list: reception sees every doctor, a doctor sees only their own patients. */
opdRoutes.get("/queue/today", auth("reception", "doctor"), async (req, res) => {
  const onlyDoctor = req.user!.role === "doctor" ? await doctorIdOf(req.user!.id) : null;
  const rows = await q(
    `select a.id, a.token, to_char(a.slot, 'HH24:MI') as slot, a.status, a.reason, a.doctor_id, a.paid_at, a.payment_ref, d.fee,
            p.id as patient_id, p.name as patient, p.age, p.gender, p.phone, u.name as doctor
       from appointments a join users p on p.id = a.patient_id
       join doctors d on d.id = a.doctor_id join users u on u.id = d.user_id
      where a.day = $1 and a.status <> 'cancelled' and ($2::int is null or a.doctor_id = $2)
      order by u.name, a.token`,
    [nowIST().day, onlyDoctor],
  );
  res.json(rows);
});

opdRoutes.post("/appointments/:id/call", auth("doctor"), async (req, res) => {
  const doctorId = await doctorIdOf(req.user!.id);
  const r = await one(
    `update appointments set status = 'in_consult', called_at = coalesce(called_at, now())
      where id = $1 and doctor_id = $2 and day = $3 and status in ('checked_in','in_consult') returning id, patient_id`,
    [Number(req.params.id), doctorId, nowIST().day],
  );
  if (!r) throw new HttpError(409, "This patient has not checked in.");
  res.json(r);
});

opdRoutes.post("/appointments/:id/no-show", auth("reception", "doctor"), async (req, res) => {
  const onlyDoctor = req.user!.role === "doctor" ? await doctorIdOf(req.user!.id) : null;
  const r = await one(
    `update appointments set status = 'no_show'
      where id = $1 and status in ('booked','checked_in') and ($2::int is null or doctor_id = $2) returning id`,
    [Number(req.params.id), onlyDoctor],
  );
  if (!r) throw new HttpError(409, "Cannot mark this token as not arrived.");
  res.json({ ok: true });
});
