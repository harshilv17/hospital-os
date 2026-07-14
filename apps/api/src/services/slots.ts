const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** All OPD slots for a doctor's session, e.g. 09:00–09:30 every 10 min → 09:00, 09:10, 09:20. */
export function opdSlots(start: string, end: string, minutes: number): string[] {
  const out: string[] = [];
  for (let t = toMin(start); t + minutes <= toMin(end); t += minutes) out.push(toHHMM(t));
  return out;
}

/** Token number = position of the slot in the session, so it is stable and needs no counter. */
export function tokenFor(slot: string, start: string, minutes: number): number {
  return (toMin(slot) - toMin(start)) / minutes + 1;
}
