"use client";
import { AlertTriangle, BedDouble, Clock, FlaskConical, MessageCircleX, Pill } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Card, PageTitle } from "@/components/ui";
import { api, fmtDay, rupees } from "@/lib/api";
import { usePoll, useSession } from "@/lib/useSession";

interface Day {
  day: string;
  visits: number;
  opd: number;
  pharmacy: number;
  ipd: number;
}
interface Summary {
  today: string;
  flow: { tokens: number; seen: number; waiting: number; no_show: number; avg_wait_min: number | null };
  money: { opd: number; pharmacy: number; ipd: number };
  beds: { total: number; occupied: number };
  doctors: { name: string; department: string; tokens: number; seen: number; no_show: number; revenue: number; avg_wait_min: number | null }[];
  series: Day[];
  alerts: { low_stock: number; expiring: number; labs_pending: number; messages_failed: number; awaiting_discharge: number };
}

// Validated categorical slots 1-3 (dataviz reference palette), fixed order: OPD, pharmacy, IPD.
const SERIES = [
  ["opd", "OPD fees", "#257de0"],
  ["pharmacy", "Pharmacy", "#f47230"],
  ["ipd", "In-patient", "#00b894"],
] as const;

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-stone-500">{sub}</p>}
    </Card>
  );
}

/** Daily revenue as stacked columns: 2px surface gap between segments, 4px rounded cap, hover tooltip, table view. */
function RevenueChart({ series }: { series: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = series.map((d) => d.opd + d.pharmacy + d.ipd);
  const max = Math.max(...totals, 1);
  const H = 200;
  const ticks = [0, 0.5, 1].map((f) => Math.round((max * f) / 1000) * 1000);
  const h = hover === null ? null : series[hover];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-sm text-stone-700">
        {SERIES.map(([, label, color]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: color }} /> {label}
          </span>
        ))}
        <span className="ml-auto text-stone-500">
          {fmtDay(series[0].day)} to {fmtDay(series[series.length - 1].day)}
        </span>
      </div>
      <div className="relative flex gap-2">
        <div className="relative w-12 shrink-0 text-right text-xs text-stone-500" style={{ height: H }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2 tabular-nums" style={{ top: H - (t / max) * H }}>
              {t >= 1000 ? `₹${t / 1000}k` : "₹0"}
            </span>
          ))}
        </div>
        <div className="relative flex-1" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-stone-100" style={{ top: H - (t / max) * H }} />
          ))}
          <div className="relative flex items-end gap-[2px]" style={{ height: H }}>
            {series.map((d, i) => (
              <div
                key={d.day}
                className="flex h-full flex-1 cursor-default flex-col justify-end"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                tabIndex={0}
                aria-label={`${fmtDay(d.day)}: ${rupees(totals[i])}`}
              >
                <div className={`flex flex-col-reverse gap-[2px] overflow-hidden rounded-t ${hover !== null && hover !== i ? "opacity-60" : ""}`}>
                  {SERIES.map(([k, , color]) =>
                    d[k] > 0 ? <div key={k} style={{ height: Math.max((d[k] / max) * H - 2, 1), background: color }} /> : null,
                  )}
                </div>
              </div>
            ))}
          </div>
          {h && hover !== null && (
            <div
              className="pointer-events-none absolute z-10 w-44 rounded-xl border border-stone-200 bg-white p-3 text-xs shadow-lg"
              style={{ left: `min(calc(${((hover + 0.5) / series.length) * 100}% + 8px), calc(100% - 11rem))`, top: 0 }}
            >
              <p className="mb-1 font-semibold text-stone-900">{fmtDay(h.day)}</p>
              {SERIES.map(([k, label, color]) => (
                <p key={k} className="flex items-center justify-between gap-2 text-stone-700">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-sm" style={{ background: color }} /> {label}
                  </span>
                  <span className="tabular-nums">{rupees(h[k])}</span>
                </p>
              ))}
              <p className="mt-1 flex justify-between border-t border-stone-100 pt-1 font-semibold text-stone-900">
                <span>Total</span>
                <span className="tabular-nums">{rupees(totals[hover])}</span>
              </p>
              <p className="text-stone-500">{h.visits} patients seen</p>
            </div>
          )}
        </div>
      </div>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-stone-600">Show as table</summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-right tabular-nums">
            <thead className="sticky top-0 bg-white text-stone-500">
              <tr>
                <th className="py-1 text-left font-medium">Day</th>
                <th className="font-medium">Seen</th>
                {SERIES.map(([k, label]) => (
                  <th key={k} className="font-medium">
                    {label}
                  </th>
                ))}
                <th className="font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {series.map((d, i) => (
                <tr key={d.day}>
                  <td className="py-1 text-left">{fmtDay(d.day)}</td>
                  <td>{d.visits}</td>
                  <td>{rupees(d.opd)}</td>
                  <td>{rupees(d.pharmacy)}</td>
                  <td>{rupees(d.ipd)}</td>
                  <td className="font-semibold">{rupees(totals[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export default function Owner() {
  const user = useSession("owner");
  const [s, setS] = useState<Summary | null>(null);
  usePoll(() => user && api<Summary>("/owner/summary").then(setS), 30_000, [user]);

  if (!user || !s) return null;
  const todayTotal = s.money.opd + s.money.pharmacy + s.money.ipd;
  const month = Math.round(s.series.reduce((a, d) => a + d.opd + d.pharmacy + d.ipd, 0));
  const alerts = [
    [s.alerts.low_stock, "medicines below reorder level", Pill],
    [s.alerts.expiring, "stock batches expire within 60 days", AlertTriangle],
    [s.alerts.labs_pending, "lab tests waiting for a report", FlaskConical],
    [s.alerts.awaiting_discharge, "patients signed off, waiting for final bill", BedDouble],
    [s.alerts.messages_failed, "WhatsApp messages failed", MessageCircleX],
  ] as const;
  return (
    <div className="space-y-6">
      <PageTitle title="Today at the hospital" sub={`${fmtDay(s.today)} · refreshes every 30 seconds`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile label="Collected today" value={rupees(todayTotal)} sub={`OPD ${rupees(s.money.opd)} · Pharmacy ${rupees(s.money.pharmacy)} · IPD ${rupees(s.money.ipd)}`} />
        <Tile label="OPD patients" value={`${s.flow.seen} / ${s.flow.tokens}`} sub={`seen / booked · ${s.flow.waiting} waiting now`} />
        <Tile label="Average wait" value={s.flow.avg_wait_min === null ? "—" : `${s.flow.avg_wait_min} min`} sub="check-in to doctor" />
        <Tile label="Didn't come" value={String(s.flow.no_show)} sub="no-shows today" />
        <Tile label="Beds occupied" value={`${s.beds.occupied} / ${s.beds.total}`} sub={`${Math.round((s.beds.occupied / Math.max(s.beds.total, 1)) * 100)}% occupancy`} />
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Revenue, last {s.series.length} days</h2>
          <p className="text-sm text-stone-600">
            Total <b className="tabular-nums">{rupees(month)}</b> · daily average <b className="tabular-nums">{rupees(Math.round(month / s.series.length))}</b>
          </p>
        </div>
        <RevenueChart series={s.series} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="overflow-x-auto p-0">
          <h2 className="px-5 pt-5 font-semibold">Doctors today</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="border-y border-stone-200 text-left text-stone-500">
              <tr>
                <th className="px-5 py-2 font-medium">Doctor</th>
                <th className="px-3 py-2 text-right font-medium">Seen / booked</th>
                <th className="px-3 py-2 text-right font-medium">No-show</th>
                <th className="px-3 py-2 text-right font-medium">Avg wait</th>
                <th className="px-5 py-2 text-right font-medium">Fees</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 tabular-nums">
              {s.doctors.map((d) => (
                <tr key={d.name}>
                  <td className="px-5 py-2.5">
                    {d.name}
                    <span className="block text-xs text-stone-500">{d.department}</span>
                  </td>
                  <td className="px-3 text-right">
                    {d.seen} / {d.tokens}
                  </td>
                  <td className="px-3 text-right">{d.no_show}</td>
                  <td className="px-3 text-right">
                    {d.avg_wait_min === null ? "—" : (
                      <span className={`inline-flex items-center gap-1 ${d.avg_wait_min > 30 ? "font-semibold text-amber-800" : ""}`}>
                        {d.avg_wait_min > 30 && <Clock size={12} />} {d.avg_wait_min} min
                      </span>
                    )}
                  </td>
                  <td className="px-5 text-right">{rupees(d.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <h2 className="font-semibold">Needs attention</h2>
          <ul className="mt-3 space-y-2.5 text-sm">
            {alerts.map(([n, label, Icon]) => (
              <li key={label} className={`flex items-center gap-2.5 ${n ? "text-stone-900" : "text-stone-400"}`}>
                <Icon size={16} className={n ? "text-amber-700" : ""} />
                <b className="w-6 tabular-nums">{n}</b> {label}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-3 text-sm">
            <Link className="font-semibold text-teal-800 underline" href="/staff/ipd/">
              Beds
            </Link>
            <Link className="font-semibold text-teal-800 underline" href="/staff/messages/">
              WhatsApp
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
