import { Router } from "express";
import { z } from "zod";
import { one, q } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { addDays, nowIST } from "../services/time.js";

export const ownerRoutes = Router();

const IST_DAY = (col: string) => `(${col} at time zone 'Asia/Kolkata')::date`;

/** One screen for the owner: today's money and flow, doctor load, 30-day trend, things needing attention. */
ownerRoutes.get("/owner/summary", auth("owner"), async (req, res) => {
  const days = z.coerce.number().int().min(7).max(90).default(30).parse(req.query.days);
  const today = nowIST().day;
  const from = addDays(today, -(days - 1));

  const [flow, money, beds, doctors, series, alerts] = await Promise.all([
    one(
      `select count(*) filter (where status <> 'cancelled')::int as tokens,
              count(*) filter (where status = 'completed')::int as seen,
              count(*) filter (where status in ('checked_in','in_consult'))::int as waiting,
              count(*) filter (where status = 'no_show')::int as no_show,
              round(avg(extract(epoch from called_at - checked_in_at) / 60) filter (where called_at is not null))::int as avg_wait_min
         from appointments where day = $1`,
      [today],
    ),
    one(
      `select (select coalesce(sum(d.fee), 0) from appointments a join doctors d on d.id = a.doctor_id
                where a.paid_at is not null and ${IST_DAY("a.paid_at")} = $1)::float8 as opd,
              coalesce(sum(total) filter (where kind = 'pharmacy'), 0)::float8 as pharmacy,
              coalesce(sum(total) filter (where kind = 'ipd'), 0)::float8 as ipd
         from bills where ${IST_DAY("created_at")} = $1`,
      [today],
    ),
    one(
      `select count(*)::int as total, count(a.id)::int as occupied
         from beds b left join admissions a on a.bed_id = b.id and a.discharged_at is null`,
    ),
    q(
      `select u.name, dep.name as department,
              count(a.id) filter (where a.status <> 'cancelled')::int as tokens,
              count(a.id) filter (where a.status = 'completed')::int as seen,
              count(a.id) filter (where a.status = 'no_show')::int as no_show,
              (count(a.id) filter (where a.paid_at is not null) * d.fee)::int as revenue,
              round(avg(extract(epoch from a.called_at - a.checked_in_at) / 60) filter (where a.called_at is not null))::int as avg_wait_min
         from doctors d join users u on u.id = d.user_id join departments dep on dep.id = d.department_id
         left join appointments a on a.doctor_id = d.id and a.day = $1
        group by d.id, u.name, dep.name
        order by tokens desc, u.name`,
      [today],
    ),
    q(
      `with days as (select g::date as day from generate_series($1::date, $2::date, interval '1 day') g),
            opd as (select ${IST_DAY("a.paid_at")} as day, sum(d.fee) as amt from appointments a join doctors d on d.id = a.doctor_id
                     where a.paid_at >= $1::date - interval '1 day' group by 1),
            seen as (select day, count(*) as n from appointments where status = 'completed' and day >= $1 group by 1),
            b as (select ${IST_DAY("created_at")} as day, sum(total) filter (where kind = 'pharmacy') as ph,
                         sum(total) filter (where kind = 'ipd') as ipd
                    from bills where created_at >= $1::date - interval '1 day' group by 1)
       select to_char(days.day, 'YYYY-MM-DD') as day, coalesce(seen.n, 0)::int as visits,
              coalesce(opd.amt, 0)::float8 as opd, coalesce(b.ph, 0)::float8 as pharmacy, coalesce(b.ipd, 0)::float8 as ipd
         from days left join opd on opd.day = days.day left join seen on seen.day = days.day left join b on b.day = days.day
        order by days.day`,
      [from, today],
    ),
    one(
      `select (select count(*) from (select m.id from medicines m left join stock_batches s on s.medicine_id = m.id and s.expiry > $1
                group by m.id having coalesce(sum(s.qty), 0) < m.reorder_level) x)::int as low_stock,
              (select count(*) from stock_batches where qty > 0 and expiry > $1 and expiry <= $1::date + 60)::int as expiring,
              (select count(*) from lab_orders where status = 'ordered')::int as labs_pending,
              (select count(*) from outbox where status = 'failed')::int as messages_failed,
              (select count(*) from admissions where discharged_at is null and summary_signed_at is not null)::int as awaiting_discharge`,
      [today],
    ),
  ]);
  res.json({ today, flow, money, beds, doctors, series, alerts });
});
