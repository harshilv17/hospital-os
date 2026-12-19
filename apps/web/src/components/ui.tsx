import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export const inputBase =
  "rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-[15px] outline-none transition focus:border-teal-700 focus:ring-4 focus:ring-teal-700/10 disabled:bg-stone-100";
export const inputCls = `w-full ${inputBase}`;

export function Button({
  variant = "primary",
  className,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "soft" }) {
  return (
    <button
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
        variant === "primary" && "bg-teal-800 text-white hover:bg-teal-900",
        variant === "soft" && "bg-teal-50 text-teal-900 hover:bg-teal-100",
        variant === "ghost" && "border border-stone-300 bg-white text-stone-800 hover:bg-stone-50",
        variant === "danger" && "border border-red-200 bg-white text-red-700 hover:bg-red-50",
        className,
      )}
    />
  );
}

export function Card({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cx("rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]", className)} />;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

const STATUS: Record<string, [string, string]> = {
  booked: ["Booked", "bg-sky-50 text-sky-800"],
  checked_in: ["Waiting", "bg-amber-50 text-amber-800"],
  in_consult: ["With doctor", "bg-teal-50 text-teal-800"],
  completed: ["Done", "bg-stone-100 text-stone-600"],
  no_show: ["Didn't come", "bg-red-50 text-red-700"],
  cancelled: ["Cancelled", "bg-stone-100 text-stone-500"],
  ordered: ["Pending", "bg-amber-50 text-amber-800"],
  reported: ["Report ready", "bg-teal-50 text-teal-800"],
};

export function Status({ status }: { status: string }) {
  const [label, cls] = STATUS[status] ?? [status, "bg-stone-100 text-stone-600"];
  return <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold", cls)}>{label}</span>;
}

export function Alert({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "info" | "warn" }) {
  if (!children) return null;
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "rounded-xl px-3.5 py-2.5 text-sm",
        tone === "error" && "bg-red-50 text-red-800",
        tone === "info" && "bg-teal-50 text-teal-900",
        tone === "warn" && "bg-amber-50 text-amber-900",
      )}
    >
      {children}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-stone-300 px-4 py-8 text-center text-sm text-stone-500">{children}</p>;
}

export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {sub && <p className="mt-1 text-stone-600">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
