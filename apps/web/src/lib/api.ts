export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
export const HOSPITAL = "Sunrise Multispeciality Hospital";
export const CITY = "Rohtak, Haryana";

export type Role = "patient" | "reception" | "doctor" | "pharmacy" | "lab" | "owner";
export interface User {
  id: number;
  role: Role;
  name: string;
}

export const homeFor: Record<Role, string> = {
  patient: "/patient/",
  reception: "/staff/reception/",
  doctor: "/staff/doctor/",
  pharmacy: "/staff/pharmacy/",
  lab: "/staff/lab/",
  owner: "/staff/owner/",
};

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const TOKEN = "hms.token";
const USER = "hms.user";

// ponytail: JWT in localStorage because the API lives on another domain; move to an httpOnly cookie behind a shared domain.
export const session = {
  get: (): User | null => {
    try {
      return JSON.parse(localStorage.getItem(USER) ?? "null");
    } catch {
      return null;
    }
  },
  set: (token: string, user: User) => {
    localStorage.setItem(TOKEN, token);
    localStorage.setItem(USER, JSON.stringify(user));
  },
  clear: () => {
    localStorage.removeItem(TOKEN);
    localStorage.removeItem(USER);
  },
};

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const token = localStorage.getItem(TOKEN);
  const res = await fetch(API + path, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (res.status === 401 && token) {
    session.clear();
    location.href = `/login/?next=${encodeURIComponent(location.pathname)}`;
  }
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Something went wrong. Please try again.");
  return res;
}

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const res = await call(path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  return res.json();
}

/** Fetch an authenticated file (report, calendar) and open or save it. */
export async function openFile(path: string, saveAs?: string) {
  const blob = await (await call(path)).blob();
  const url = URL.createObjectURL(blob);
  if (saveAs) {
    const a = Object.assign(document.createElement("a"), { href: url, download: saveAs });
    a.click();
  } else window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Today in India as YYYY-MM-DD, plus n days. */
export function istDay(n = 0) {
  return new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
}

export const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

/** Go back where the user was headed, but only to a path on this site. */
export function nextPath(fallback: string) {
  const next = new URLSearchParams(location.search).get("next") ?? "";
  return next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}
