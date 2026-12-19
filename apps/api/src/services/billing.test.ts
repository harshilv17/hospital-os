import assert from "node:assert/strict";
import { test } from "node:test";
import { allocateFEFO, bedDays, gstSplit, unitsFor } from "./billing.js";
import { render } from "./whatsapp.js";
import { readShare, shareLink, shareToken } from "./share.js";

test("GST split of an MRP-inclusive amount", () => {
  assert.deepEqual(gstSplit(112, 12), { taxable: 100, gst: 12 });
  assert.deepEqual(gstSplit(50, 0), { taxable: 50, gst: 0 });
  const { taxable, gst } = gstSplit(33.6, 12);
  assert.equal(Math.round((taxable + gst) * 100), 3360); // parts always add back to the amount
});

test("units for a course", () => {
  assert.equal(unitsFor("1-0-1", 5), 10);
  assert.equal(unitsFor("1-1-1", 3), 9);
  assert.equal(unitsFor("SOS", 5), null);
});

test("bed days", () => {
  const t0 = new Date("2026-12-01T10:00:00Z");
  assert.equal(bedDays(t0, new Date("2026-12-01T12:00:00Z")), 1);
  assert.equal(bedDays(t0, new Date("2026-12-03T09:00:00Z")), 2);
  assert.equal(bedDays(t0, new Date("2026-12-03T11:00:00Z")), 3);
});

test("FEFO takes soonest-expiring batches first", () => {
  const b = [
    { id: 1, batch: "A", expiry: "2027-01-31", mrp: 2, qty: 6 },
    { id: 2, batch: "B", expiry: "2027-06-30", mrp: 2.2, qty: 50 },
  ];
  assert.deepEqual(
    allocateFEFO(b, 10)!.map((x) => [x.batch.batch, x.qty]),
    [["A", 6], ["B", 4]],
  );
  assert.equal(allocateFEFO(b, 57), null); // not enough stock
});

test("WhatsApp template rendering", () => {
  assert.equal(render("hos_report", ["Lipid profile", "https://x/v/?t=1"]), "Your Lipid profile report is ready. Open: https://x/v/?t=1");
});

test("share links round-trip and reject tampering", () => {
  process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
  const t = new URL(shareLink({ k: "visit", id: 7 })).searchParams.get("t")!;
  assert.deepEqual(readShare(t), { k: "visit", id: 7 });
  assert.ok(t.length < 40, `link token is short (${t.length})`);
  assert.throws(() => readShare(t.slice(0, -2) + "xx")); // tampered signature
  assert.throws(() => readShare(t.replace(/^v7/, "v8"))); // someone else's visit
  assert.throws(() => readShare(shareToken({ k: "visit", id: 7 }, Date.now() - 31 * 86_400_000))); // expired
});
