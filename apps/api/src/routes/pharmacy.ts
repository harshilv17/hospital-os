import { Router } from "express";
import { z } from "zod";
import { HOSPITAL } from "../config.js";
import { one, q, tx } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { allocateFEFO, gstSplit, money, type Batch } from "../services/billing.js";
import { nowIST } from "../services/time.js";

export const pharmacyRoutes = Router();

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Prescriptions from the last two days, newest undispensed first. */
pharmacyRoutes.get("/pharmacy/queue", auth("pharmacy"), async (_req, res) => {
  const rows = await q(
    `select c.id, c.signed_at, c.dispensed_at, p.name as patient, p.phone, u.name as doctor, a.token,
            (select b.id from bills b where b.consultation_id = c.id) as bill_id,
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

/** Every medicine with its sellable stock (not expired) and batches, soonest expiry first. */
pharmacyRoutes.get("/pharmacy/stock", auth("pharmacy", "owner"), async (_req, res) => {
  const rows = await q(
    `select m.id, m.name, m.gst_rate, m.reorder_level,
            coalesce(sum(b.qty) filter (where b.expiry > $1), 0)::int as in_stock,
            min(b.expiry) filter (where b.qty > 0 and b.expiry > $1) as next_expiry,
            coalesce(json_agg(json_build_object('id', b.id, 'batch', b.batch, 'expiry', b.expiry, 'mrp', b.mrp::float8, 'qty', b.qty)
                              order by b.expiry) filter (where b.qty > 0), '[]') as batches
       from medicines m left join stock_batches b on b.medicine_id = m.id
      group by m.id order by m.name`,
    [nowIST().day],
  );
  res.json(rows);
});

pharmacyRoutes.post("/pharmacy/medicines", auth("pharmacy"), async (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(2).max(120),
      gstRate: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(18)]).default(12),
      reorderLevel: z.number().int().min(0).max(100_000).default(30),
    })
    .parse(req.body);
  const m = await one("insert into medicines (name, gst_rate, reorder_level) values ($1, $2, $3) returning id", [b.name, b.gstRate, b.reorderLevel]);
  res.status(201).json(m);
});

/** Purchase entry: a new batch, or more units of a batch already on the shelf. */
pharmacyRoutes.post("/pharmacy/batches", auth("pharmacy"), async (req, res) => {
  const b = z
    .object({
      medicineId: z.number().int(),
      batch: z.string().trim().min(1).max(40),
      expiry: Day,
      mrp: z.number().positive().max(100_000),
      qty: z.number().int().positive().max(100_000),
    })
    .parse(req.body);
  if (b.expiry <= nowIST().day) throw new HttpError(400, "This batch has already expired.");
  const r = await one(
    `insert into stock_batches (medicine_id, batch, expiry, mrp, qty) values ($1, $2, $3, $4, $5)
     on conflict (medicine_id, batch) do update set qty = stock_batches.qty + excluded.qty, mrp = excluded.mrp
     returning id, qty`,
    [b.medicineId, b.batch.toUpperCase(), b.expiry, b.mrp, b.qty],
  );
  res.status(201).json(r);
});

const BillBody = z.object({
  consultationId: z.number().int().optional(),
  patientName: z.string().trim().max(80).default(""),
  paidBy: z.enum(["cash", "upi", "card"]),
  items: z.array(z.object({ medicineId: z.number().int(), qty: z.number().int().positive().max(10_000) })).max(40),
});

/**
 * Sell and dispense in one transaction: stock leaves the soonest-expiring batches first,
 * the prescription is marked dispensed, and a GST invoice is created. Items the patient
 * buys elsewhere are simply left out; an empty bill just marks the prescription dispensed.
 */
pharmacyRoutes.post("/pharmacy/bills", auth("pharmacy"), async (req, res) => {
  const b = BillBody.parse(req.body);
  if (!b.consultationId && b.items.length === 0) throw new HttpError(400, "Add at least one medicine.");
  const today = nowIST().day;

  const out = await tx(async (c) => {
    let patientId: number | null = null;
    let patientName = b.patientName;
    if (b.consultationId) {
      const rx = await c.query(
        `select c.dispensed_at, a.patient_id, p.name from consultations c join appointments a on a.id = c.appointment_id
           join users p on p.id = a.patient_id where c.id = $1 for update of c`,
        [b.consultationId],
      );
      if (!rx.rows[0]) throw new HttpError(404, "Prescription not found.");
      if (rx.rows[0].dispensed_at) throw new HttpError(409, "Already dispensed.");
      patientId = rx.rows[0].patient_id;
      patientName = rx.rows[0].name;
      await c.query("update consultations set dispensed_at = now() where id = $1", [b.consultationId]);
    }
    if (b.items.length === 0) return { billId: null };

    const lines: { description: string; batch: Batch; qty: number; gstRate: number; amount: number }[] = [];
    for (const it of b.items) {
      const m = await c.query("select name, gst_rate from medicines where id = $1", [it.medicineId]);
      if (!m.rows[0]) throw new HttpError(404, "Medicine not found.");
      // lock this medicine's batches so two counters cannot sell the same strip
      const batches = await c.query<Batch>(
        `select id, batch, to_char(expiry, 'YYYY-MM-DD') as expiry, mrp::float8 as mrp, qty from stock_batches
          where medicine_id = $1 and qty > 0 and expiry > $2 order by expiry, id for update`,
        [it.medicineId, today],
      );
      const plan = allocateFEFO(batches.rows, it.qty);
      if (!plan) {
        const have = batches.rows.reduce((s, x) => s + x.qty, 0);
        throw new HttpError(409, `Only ${have} of ${m.rows[0].name} in stock.`);
      }
      for (const p of plan) {
        await c.query("update stock_batches set qty = qty - $2 where id = $1", [p.batch.id, p.qty]);
        lines.push({ description: m.rows[0].name, batch: p.batch, qty: p.qty, gstRate: m.rows[0].gst_rate, amount: money(p.qty * p.batch.mrp) });
      }
    }
    const total = money(lines.reduce((s, l) => s + l.amount, 0));
    const gst = money(lines.reduce((s, l) => s + gstSplit(l.amount, l.gstRate).gst, 0));
    const bill = await c.query(
      `insert into bills (kind, patient_id, patient_name, consultation_id, total, gst, paid_by, created_by)
       values ('pharmacy', $1, $2, $3, $4, $5, $6, $7) returning id`,
      [patientId, patientName, b.consultationId ?? null, total, gst, b.paidBy, req.user!.id],
    );
    for (const l of lines) {
      await c.query(
        `insert into bill_items (bill_id, description, batch_id, batch, expiry, qty, rate, gst_rate, amount)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [bill.rows[0].id, l.description, l.batch.id, l.batch.batch, l.batch.expiry, l.qty, l.batch.mrp, l.gstRate, l.amount],
      );
    }
    return { billId: bill.rows[0].id as number };
  });
  res.status(201).json(out);
});

/** Printable invoice for pharmacy and IPD bills. */
pharmacyRoutes.get("/bills/:id", auth("pharmacy", "reception", "owner"), async (req, res) => {
  const bill = await one(
    `select b.id, b.kind, b.patient_name, b.total::float8, b.gst::float8, b.paid_by, b.created_at, s.name as cashier,
            p.phone, a.admitted_at, a.discharged_at
       from bills b join users s on s.id = b.created_by left join users p on p.id = b.patient_id
       left join admissions a on a.id = b.admission_id
      where b.id = $1`,
    [Number(req.params.id)],
  );
  if (!bill) throw new HttpError(404, "Bill not found.");
  const items = await q(
    `select description, batch, to_char(expiry, 'MM/YY') as expiry, qty::float8, rate::float8, gst_rate, amount::float8
       from bill_items where bill_id = $1 order by id`,
    [bill.id],
  );
  res.json({ ...bill, items, hospital: HOSPITAL, gstin: process.env.HOSPITAL_GSTIN ?? null });
});
