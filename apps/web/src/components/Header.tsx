"use client";
import { Activity, LogOut } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { HOSPITAL, homeFor, session, type User } from "@/lib/api";

const NAV: Record<User["role"], [string, string][]> = {
  patient: [
    ["Book OPD", "/book/"],
    ["My health", "/patient/"],
  ],
  reception: [
    ["Front desk", "/staff/reception/"],
    ["Beds", "/staff/ipd/"],
    ["WhatsApp", "/staff/messages/"],
    ["Check-in kiosk", "/checkin/"],
    ["Queue screen", "/display/"],
  ],
  doctor: [
    ["My OPD", "/staff/doctor/"],
    ["In-patients", "/staff/ipd/"],
  ],
  pharmacy: [["Pharmacy", "/staff/pharmacy/"]],
  lab: [["Lab orders", "/staff/lab/"]],
  owner: [
    ["Dashboard", "/staff/owner/"],
    ["Beds", "/staff/ipd/"],
    ["WhatsApp", "/staff/messages/"],
  ],
};

export function Header() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => setUser(session.get()), []);

  return (
    <header className="site-chrome border-b border-stone-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href={user ? homeFor[user.role] : "/"} className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-teal-800 text-white">
            <Activity size={18} strokeWidth={2.5} />
          </span>
          <span className="leading-tight">
            <span className="block text-[15px] font-bold tracking-tight">Hospital OS</span>
            <span className="block text-xs text-stone-500">{HOSPITAL}</span>
          </span>
        </Link>
        <nav className="ml-auto flex flex-wrap items-center gap-1 text-sm">
          {(user ? NAV[user.role] : [["Book OPD", "/book/"]]).map(([label, href]) => (
            <Link key={href} href={href} className="rounded-lg px-3 py-2 font-medium text-stone-700 hover:bg-stone-100">
              {label}
            </Link>
          ))}
          {user ? (
            <button
              onClick={() => {
                session.clear();
                location.href = "/";
              }}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 font-medium text-stone-500 hover:bg-stone-100"
              title={`Sign out ${user.name}`}
            >
              <LogOut size={15} /> {user.name.split(" ").slice(0, 2).join(" ")}
            </button>
          ) : (
            <Link href="/login/" className="rounded-lg bg-teal-800 px-3.5 py-2 font-semibold text-white hover:bg-teal-900">
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
