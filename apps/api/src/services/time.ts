// The hospital runs on IST regardless of where the server is hosted.
const IST_OFFSET_MS = 330 * 60_000;

/** Current date and HH:MM in India. */
export function nowIST(at = Date.now()) {
  const iso = new Date(at + IST_OFFSET_MS).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** 'YYYY-MM-DD' shifted by n days. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** An IST wall-clock moment as a UTC Date. */
export function istToUtc(day: string, hhmm: string): Date {
  return new Date(Date.parse(`${day}T${hhmm}:00Z`) - IST_OFFSET_MS);
}
