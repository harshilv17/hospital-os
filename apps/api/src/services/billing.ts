/** Paise-safe rounding to 2 decimals. */
export const money = (n: number) => Math.round(n * 100) / 100;

/** Indian MRP includes GST: split a GST-inclusive amount into taxable value and tax. */
export function gstSplit(amount: number, rate: number) {
  const taxable = money(amount / (1 + rate / 100));
  return { taxable, gst: money(amount - taxable) };
}

/** Units for a course: 1-0-1 for 5 days = 10. SOS or unknown notation returns null (pharmacist decides). */
export function unitsFor(frequency: string, days: number): number | null {
  const m = frequency.trim().match(/^(\d)\s*-\s*(\d)\s*-\s*(\d)$/);
  if (!m) return null;
  return (Number(m[1]) + Number(m[2]) + Number(m[3])) * Math.max(days, 1);
}

// ponytail: bed days = started 24-hour periods (min 1); switch to midnight census if the hospital bills that way.
export function bedDays(admittedAt: Date, until = new Date()): number {
  return Math.max(1, Math.ceil((until.getTime() - admittedAt.getTime()) / 86_400_000));
}

export interface Batch {
  id: number;
  batch: string;
  expiry: string;
  mrp: number;
  qty: number;
}

/** First-expiry-first-out: take units from the batches expiring soonest. Batches must be sorted by expiry. */
export function allocateFEFO(batches: Batch[], want: number): { batch: Batch; qty: number }[] | null {
  const out: { batch: Batch; qty: number }[] = [];
  let left = want;
  for (const b of batches) {
    if (left <= 0) break;
    const take = Math.min(b.qty, left);
    if (take > 0) out.push({ batch: b, qty: take });
    left -= take;
  }
  return left > 0 ? null : out;
}
