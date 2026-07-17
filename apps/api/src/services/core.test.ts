import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReminders, doseTimes, toICS } from "./reminders.js";
import { validSignature } from "./payments.js";
import { ClinicalNote, unsupportedItems } from "./scribe.js";
import { opdSlots, tokenFor } from "./slots.js";
import { addDays, istToUtc, nowIST } from "./time.js";

test("OPD slots and tokens", () => {
  assert.deepEqual(opdSlots("09:00", "09:30", 10), ["09:00", "09:10", "09:20"]);
  assert.deepEqual(opdSlots("09:00", "09:25", 10), ["09:00", "09:10"]); // last slot must fit
  assert.equal(tokenFor("09:00", "09:00", 10), 1);
  assert.equal(tokenFor("10:30", "09:00", 10), 10);
});

test("IST helpers", () => {
  // 20:00 UTC is 01:30 next day in India
  assert.deepEqual(nowIST(Date.parse("2026-12-08T20:00:00Z")), { day: "2026-12-09", time: "01:30" });
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(istToUtc("2026-12-08", "08:00").toISOString(), "2026-12-08T02:30:00.000Z");
});

test("dose times from 1-0-1 notation", () => {
  assert.deepEqual(doseTimes("1-0-1"), ["08:00", "21:00"]);
  assert.deepEqual(doseTimes("0-0-1"), ["21:00"]);
  assert.deepEqual(doseTimes("SOS"), []);
});

test("reminders and calendar file", () => {
  const r = buildReminders([
    {
      doctor: "Dr. Mehta",
      day: "2026-12-08",
      follow_up_date: "2026-12-15",
      items: [{ medicine: "Amlodipine", dose: "5 mg", frequency: "1-0-0", timing: "after food", duration_days: 30 }],
    },
  ]);
  assert.equal(r.length, 2);
  assert.equal(r[0].end, "2027-01-06"); // 30 days including the first
  assert.equal(r[1].kind, "revisit");
  const ics = toICS(r, "Sunrise Hospital");
  assert.match(ics, /RRULE:FREQ=DAILY;COUNT=30/);
  assert.match(ics, /DTSTART:20261208T023000Z/);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 2);
});

test("scribe flags medicines and tests the transcript never mentions", () => {
  const note = ClinicalNote.parse({
    medicines: [
      { medicine: "Paracetamol 650", dose: "650 mg", frequency: "1-1-1", durationDays: 3 },
      { medicine: "Azithromycin", dose: "500 mg", frequency: "1-0-0", durationDays: 5 },
    ],
    labTests: ["CBC", "Dengue NS1"],
  });
  const flags = unsupportedItems(note, "Fever for two days. Give paracetamol 650 thrice a day. Get a CBC done.");
  assert.deepEqual(flags, ["Azithromycin", "Dengue NS1"]);
});

test("scribe output fills defaults for missing fields", () => {
  const note = ClinicalNote.parse({ diagnosis: "Viral fever" });
  assert.deepEqual(note.medicines, []);
  assert.equal(note.followUpDays, null);
});

test("razorpay signature check", async () => {
  const { createHmac } = await import("node:crypto");
  const sig = createHmac("sha256", "secret").update("order_1|pay_1").digest("hex");
  assert.equal(validSignature("order_1", "pay_1", sig, "secret"), true);
  assert.equal(validSignature("order_1", "pay_2", sig, "secret"), false); // payment id swapped
  assert.equal(validSignature("order_1", "pay_1", "abc", "secret"), false);
});
