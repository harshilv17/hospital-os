import { readFile } from "node:fs/promises";
import { hashPassword } from "../services/auth.js";
import { checkinCode } from "../services/auth.js";
import { opdSlots, tokenFor } from "../services/slots.js";
import { addDays, nowIST } from "../services/time.js";
import { one, pool, tx } from "./index.js";

// Works from src/db (tsx) and dist/db (built): both resolve to apps/api/src/db/schema.sql.
const SCHEMA = new URL("../../src/db/schema.sql", import.meta.url);

// Fictional staff for the demo hospital. Everyone signs in with DEMO_PASSWORD.
export const DEMO_PASSWORD = "demo1234";
const DEPARTMENTS = ["General Medicine", "Cardiology", "Orthopaedics", "Paediatrics", "Gynaecology", "ENT", "Ophthalmology", "Dermatology"];
const DOCTORS = [
  // name, department, qualification, room, opd_start, opd_end, fee
  ["Dr. Anil Verma", "General Medicine", "MBBS, MD (Medicine)", "OPD 101", "08:00", "22:00", 300],
  ["Dr. Meenakshi Rao", "General Medicine", "MBBS, MD (Medicine)", "OPD 102", "09:00", "14:00", 300],
  ["Dr. Vikram Sethi", "Cardiology", "MD, DM (Cardiology)", "OPD 201", "10:00", "15:00", 700],
  ["Dr. Rajesh Khanna", "Orthopaedics", "MS (Ortho)", "OPD 205", "09:00", "14:00", 500],
  ["Dr. Neha Bansal", "Paediatrics", "MD (Paediatrics)", "OPD 110", "09:00", "15:00", 400],
  ["Dr. Sunita Arora", "Gynaecology", "MS (Obs & Gynae)", "OPD 120", "09:00", "14:00", 500],
  ["Dr. Pradeep Jain", "ENT", "MS (ENT)", "OPD 130", "10:00", "14:00", 400],
  ["Dr. Kavita Menon", "Ophthalmology", "MS (Ophthalmology)", "OPD 140", "09:00", "13:00", 400],
  ["Dr. Arjun Kapoor", "Dermatology", "MD (Dermatology)", "OPD 150", "11:00", "16:00", 500],
] as const;
const STAFF = [
  ["reception", "Front Desk", "9000000001"],
  ["pharmacy", "Pharmacy Counter", "9000000002"],
  ["lab", "Pathology Lab", "9000000003"],
] as const;
const DEMO_PATIENT = { name: "Ravi Sharma", phone: "9000000100", age: 46, gender: "male" };

export async function setupDatabase() {
  await pool.query(await readFile(SCHEMA, "utf8"));
  if (!(await one("select 1 from departments limit 1"))) await seedOpd();
  if (!(await one("select 1 from wards limit 1"))) await seedOperations();
}

async function seedOpd() {
  const pw = hashPassword(DEMO_PASSWORD);
  await tx(async (c) => {
    for (const d of DEPARTMENTS) await c.query("insert into departments (name) values ($1)", [d]);
    for (const [role, name, phone] of STAFF) {
      await c.query("insert into users (role, name, phone, password_hash) values ($1, $2, $3, $4)", [role, name, phone, pw]);
    }
    let i = 10;
    let firstDoctorId = 0;
    for (const [name, dep, qual, room, start, end, fee] of DOCTORS) {
      const u = await c.query("insert into users (role, name, phone, password_hash) values ('doctor', $1, $2, $3) returning id", [
        name,
        `90000000${i++}`,
        pw,
      ]);
      const d = await c.query(
        `insert into doctors (user_id, department_id, qualification, room, opd_start, opd_end, fee)
         values ($1, (select id from departments where name = $2), $3, $4, $5, $6, $7) returning id`,
        [u.rows[0].id, dep, qual, room, start, end, fee],
      );
      firstDoctorId ||= d.rows[0].id;
    }

    // One past visit so the patient app has records and reminders to show.
    const p = await c.query(
      "insert into users (role, name, phone, password_hash, age, gender) values ('patient', $1, $2, $3, $4, $5) returning id",
      [DEMO_PATIENT.name, DEMO_PATIENT.phone, pw, DEMO_PATIENT.age, DEMO_PATIENT.gender],
    );
    const yesterday = addDays(nowIST().day, -1);
    const a = await c.query(
      `insert into appointments (patient_id, doctor_id, day, slot, token, reason, checkin_code, status, checked_in_at)
       values ($1, $2, $3, '10:00', 13, 'Headache and dizziness', $4, 'completed', now() - interval '1 day') returning id`,
      [p.rows[0].id, firstDoctorId, yesterday, checkinCode()],
    );
    const con = await c.query(
      `insert into consultations (appointment_id, transcript, note, patient_summary, follow_up_date, signed_at, dispensed_at)
       values ($1, $2, $3, $4, $5, now() - interval '1 day', now() - interval '1 day') returning id`,
      [
        a.rows[0].id,
        "46 year old male with headache and dizziness for one week. BP 158 by 98, pulse 84. Likely stage 2 hypertension. Start amlodipine 5 mg once in the morning after breakfast for 30 days. Get a lipid profile and serum creatinine. Reduce salt, walk 30 minutes daily. Review after 2 weeks with reports.",
        {
          subjective: "Headache and dizziness for one week.",
          objective: "BP 158/98 mmHg, pulse 84/min.",
          assessment: "Raised blood pressure on examination, consistent with stage 2 hypertension.",
          diagnosis: "Stage 2 hypertension",
          plan: "Start amlodipine. Lipid profile and serum creatinine. Low-salt diet, 30 min walk daily. Review in 2 weeks.",
        },
        "Your blood pressure is high. Take Amlodipine 5 mg once every morning after breakfast for 30 days. Get a lipid profile and serum creatinine test done. Eat less salt and walk for 30 minutes every day. Come back in 2 weeks with your reports.",
        addDays(yesterday, 14),
      ],
    );
    await c.query(
      `insert into prescription_items (consultation_id, medicine, dose, frequency, timing, duration_days)
       values ($1, 'Amlodipine', '5 mg', '1-0-0', 'after breakfast', 30)`,
      [con.rows[0].id],
    );
    await c.query("insert into lab_orders (consultation_id, test) values ($1, 'Lipid profile'), ($1, 'Serum creatinine')", [con.rows[0].id]);
  });
  console.log("database seeded with demo hospital");
}

const MEDICINES = [
  // name, gst %, reorder level, mrp per unit
  ["Amlodipine 5 mg", 12, 60, 2.1],
  ["Telmisartan 40 mg", 12, 60, 4.5],
  ["Metformin 500 mg", 12, 90, 1.8],
  ["Atorvastatin 10 mg", 12, 60, 6.2],
  ["Paracetamol 650 mg", 12, 200, 2.0],
  ["Pantoprazole 40 mg", 12, 100, 5.8],
  ["Azithromycin 500 mg", 12, 30, 24.0],
  ["Amoxicillin 500 mg", 12, 60, 7.5],
  ["Cetirizine 10 mg", 12, 60, 1.6],
  ["Ibuprofen 400 mg", 12, 60, 1.4],
  ["ORS sachet", 5, 40, 22.0],
  ["Cough syrup 100 ml", 12, 15, 98.0],
] as const;
const WARDS = [
  ["General Ward", 1200, 8, "G"],
  ["Semi-private", 2500, 4, "S"],
  ["Private Room", 4000, 3, "P"],
  ["ICU", 9000, 4, "ICU-"],
] as const;

/** Pharmacy, wards, owner login and a month of demo history. Runs once, also on databases seeded before these existed. */
async function seedOperations() {
  const pw = hashPassword(DEMO_PASSWORD);
  const today = nowIST().day;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // deterministic demo data

  await tx(async (c) => {
    await c.query(
      "insert into users (role, name, phone, password_hash) values ('owner', 'Hospital Owner', '9000000004', $1) on conflict (phone) do nothing",
      [pw],
    );

    for (const [i, [name, gst, reorder, mrp]] of MEDICINES.entries()) {
      const m = await c.query("insert into medicines (name, gst_rate, reorder_level) values ($1, $2, $3) returning id", [name, gst, reorder]);
      // two batches each; Cough syrup runs low and Azithromycin has a batch close to expiry, so the alerts have something to show
      const qty = name.startsWith("Cough") ? 8 : 150 + i * 20;
      await c.query("insert into stock_batches (medicine_id, batch, expiry, mrp, qty) values ($1, $2, $3, $4, $5)", [
        m.rows[0].id, `B${2401 + i}`, addDays(today, name.startsWith("Azithro") ? 40 : 200 + i * 10), mrp, qty,
      ]);
      await c.query("insert into stock_batches (medicine_id, batch, expiry, mrp, qty) values ($1, $2, $3, $4, $5)", [
        m.rows[0].id, `B${2501 + i}`, addDays(today, 500), Math.round(mrp * 108) / 100, name.startsWith("Cough") ? 0 : 200,
      ]);
    }

    for (const [name, rate, n, prefix] of WARDS) {
      const w = await c.query("insert into wards (name, daily_rate) values ($1, $2) returning id", [name, rate]);
      for (let b = 1; b <= n; b++) await c.query("insert into beds (ward_id, label) values ($1, $2)", [w.rows[0].id, `${prefix}${b}`]);
    }

    // A patient in the general ward for two days with the doctor's progress notes, ready for an AI discharge summary.
    const doc = await c.query("select d.id, d.user_id from doctors d join users u on u.id = d.user_id order by d.id limit 1");
    const p = await c.query(
      `insert into users (role, name, phone, age, gender) values ('patient', 'Sunita Devi', '9000000101', 58, 'female')
       on conflict (phone) do update set phone = excluded.phone returning id`,
    );
    const bed = await c.query("select b.id from beds b join wards w on w.id = b.ward_id where w.name = 'General Ward' and b.label = 'G3'");
    const adm = await c.query(
      `insert into admissions (patient_id, doctor_id, bed_id, reason, admitted_at)
       values ($1, $2, $3, 'Fever for 5 days with body ache and low platelet count', now() - interval '50 hours') returning id`,
      [p.rows[0].id, doc.rows[0].id, bed.rows[0].id],
    );
    const notes = [
      ["50 hours", "Admitted with fever 5 days, body ache, retro-orbital pain. Temp 102 F, BP 110/70, pulse 98. NS1 antigen positive. Platelets 62,000. Dengue fever without warning signs. Start IV normal saline 100 ml per hour, paracetamol 650 mg 1-1-1, no NSAIDs. CBC twice daily."],
      ["26 hours", "Fever down to 100 F. Eating better. Platelets 48,000, no bleeding. Continue IV fluids and paracetamol. Repeat CBC in the evening."],
      ["4 hours", "Afebrile for 24 hours. Platelets rising, 91,000. Taking orally well, IV fluids stopped. Fit for discharge. Paracetamol 650 mg SOS for fever for 5 days. Plenty of oral fluids, ORS twice daily. Return if bleeding, black stools or severe abdominal pain. Review in OPD after 5 days with CBC."],
    ];
    for (const [ago, text] of notes) {
      await c.query(`insert into admission_notes (admission_id, author_id, text, at) values ($1, $2, $3, now() - $4::interval)`, [
        adm.rows[0].id, doc.rows[0].user_id, text, ago,
      ]);
    }
    const staff = await c.query("select id from users where phone = '9000000001'");
    const pharmacist = await c.query("select id from users where phone = '9000000002'");
    for (const [d, amt] of [["CBC x 4", 1200], ["NS1 antigen test", 600], ["IV fluids and consumables", 1850]] as const) {
      await c.query("insert into admission_charges (admission_id, description, amount, added_by) values ($1, $2, $3, $4)", [
        adm.rows[0].id, d, amt, staff.rows[0].id,
      ]);
    }

    // 30 days of past OPD visits and pharmacy sales so the owner dashboard shows a real trend.
    const doctors = await c.query("select id, to_char(opd_start, 'HH24:MI') as s, to_char(opd_end, 'HH24:MI') as e, slot_minutes as m from doctors");
    const patients: number[] = [];
    for (let i = 0; i < 60; i++) {
      const r = await c.query(
        `insert into users (role, name, phone, age, gender) values ('patient', $1, $2, $3, $4) on conflict (phone) do nothing returning id`,
        [`Demo Patient ${i + 1}`, String(9100000000 + i), 18 + Math.floor(rand() * 60), rand() < 0.5 ? "female" : "male"],
      );
      if (r.rows[0]) patients.push(r.rows[0].id);
    }
    for (let back = 30; back >= 1; back--) {
      const day = addDays(today, -back);
      const sunday = new Date(`${day}T00:00:00Z`).getUTCDay() === 0;
      if (back % 3 === 0) {
        // a discharge every few days (final bills only; the stays themselves are not seeded)
        await c.query(
          `insert into bills (kind, patient_name, total, paid_by, created_by, created_at)
           values ('ipd', 'Demo discharge', $1, 'upi', $2, $3::timestamptz)`,
          [Math.round(9000 + rand() * 40000), staff.rows[0].id, `${day}T16:00:00+05:30`],
        );
      }
      for (const d of doctors.rows) {
        const slots = opdSlots(d.s, d.e, d.m);
        const n = Math.floor(rand() * (sunday ? 4 : 12)) + (sunday ? 0 : 4);
        for (let k = 0; k < n && k < slots.length; k++) {
          const slot = slots[k * 2] ?? slots[k];
          const noShow = rand() < 0.08;
          const paidAt = `${day}T${slot}:00+05:30`;
          await c.query(
            `insert into appointments (patient_id, doctor_id, day, slot, token, reason, checkin_code, status, paid_at, payment_ref,
                                       checked_in_at, called_at)
             values ($1, $2, $3, $4, $5, '', $6, $7, $8, $9, $8, $8::timestamptz + $10::interval)
             on conflict do nothing`,
            [
              patients[Math.floor(rand() * patients.length)], d.id, day, slot, tokenFor(slot, d.s, d.m), checkinCode(),
              noShow ? "no_show" : "completed", noShow ? null : paidAt, noShow ? null : rand() < 0.6 ? "cash" : "DEMO",
              `${10 + Math.floor(rand() * 40)} minutes`,
            ],
          );
          if (!noShow && rand() < 0.55) {
            const amt = Math.round((80 + rand() * 700) * 100) / 100;
            await c.query(
              `insert into bills (kind, patient_name, total, gst, paid_by, created_by, created_at)
               values ('pharmacy', 'Demo sale', $1, $2, 'cash', $3, $4::timestamptz + interval '20 minutes')`,
              [amt, Math.round((amt - amt / 1.12) * 100) / 100, pharmacist.rows[0].id, paidAt],
            );
          }
        }
      }
    }
  });
  console.log("database seeded with pharmacy, wards and demo history");
}

// `npm run db:setup`
if (import.meta.url === `file://${process.argv[1]}`) {
  await setupDatabase();
  await pool.end();
}
