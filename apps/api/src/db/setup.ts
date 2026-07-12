import { readFile } from "node:fs/promises";
import { hashPassword } from "../services/auth.js";
import { checkinCode } from "../services/auth.js";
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
  if (await one("select 1 from departments limit 1")) return; // already seeded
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

// `npm run db:setup`
if (import.meta.url === `file://${process.argv[1]}`) {
  await setupDatabase();
  await pool.end();
}
