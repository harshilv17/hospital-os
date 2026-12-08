import { addDays, istToUtc } from "./time.js";

export interface RxItem {
  medicine: string;
  dose: string;
  frequency: string;
  timing: string;
  duration_days: number;
}
export interface VisitForReminders {
  doctor: string;
  day: string; // visit date, YYYY-MM-DD (IST)
  follow_up_date: string | null;
  items: RxItem[];
}
export interface Reminder {
  kind: "medicine" | "revisit";
  title: string;
  detail: string;
  start: string; // YYYY-MM-DD
  end: string;
  times: string[]; // HH:MM, IST
}

// Indian OPD notation 1-0-1 = morning-afternoon-night.
const DOSE_TIMES = ["08:00", "14:00", "21:00"];

export function doseTimes(frequency: string): string[] {
  const m = frequency.trim().match(/^(\d)\s*-\s*(\d)\s*-\s*(\d)$/);
  if (!m) return []; // SOS / as needed: no fixed time
  return DOSE_TIMES.filter((_, i) => Number(m[i + 1]) > 0);
}

export function buildReminders(visits: VisitForReminders[]): Reminder[] {
  const out: Reminder[] = [];
  for (const v of visits) {
    for (const it of v.items) {
      out.push({
        kind: "medicine",
        title: `${it.medicine} ${it.dose}`.trim(),
        detail: [it.frequency, it.timing, `for ${it.duration_days} days`].filter(Boolean).join(" · "),
        start: v.day,
        end: addDays(v.day, Math.max(it.duration_days, 1) - 1),
        times: doseTimes(it.frequency),
      });
    }
    if (v.follow_up_date) {
      out.push({
        kind: "revisit",
        title: `Revisit ${v.doctor}`,
        detail: "Follow-up visit. Book your OPD token in the app.",
        start: v.follow_up_date,
        end: v.follow_up_date,
        times: ["10:00"],
      });
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** iCalendar file: phones turn each event into a real alarm, so reminders work without SMS. */
export function toICS(reminders: Reminder[], hospital: string): string {
  const now = stamp(new Date());
  const events: string[] = [];
  reminders.forEach((r, i) => {
    const days = Math.round((Date.parse(r.end) - Date.parse(r.start)) / 86_400_000) + 1;
    r.times.forEach((t, j) => {
      events.push(
        [
          "BEGIN:VEVENT",
          `UID:hms-${r.kind}-${i}-${j}-${r.start}@hms`,
          `DTSTAMP:${now}`,
          `DTSTART:${stamp(istToUtc(r.start, t))}`,
          "DURATION:PT15M",
          ...(days > 1 ? [`RRULE:FREQ=DAILY;COUNT=${days}`] : []),
          `SUMMARY:${esc(r.kind === "medicine" ? `Take ${r.title}` : r.title)}`,
          `DESCRIPTION:${esc(`${r.detail}\n${hospital}`)}`,
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          `DESCRIPTION:${esc(r.title)}`,
          "TRIGGER:-PT0M",
          "END:VALARM",
          "END:VEVENT",
        ].join("\r\n"),
      );
    });
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hospital OS//Reminders//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR", ""].join("\r\n");
}
