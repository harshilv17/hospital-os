"use client";
import { useEffect, useState } from "react";
import { session, type Role, type User } from "./api";

/** Current user; sends to login if signed out or the wrong role. null while checking. */
export function useSession(...roles: Role[]): User | null {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    const u = session.get();
    if (!u || (roles.length && !roles.includes(u.role))) {
      location.href = `/login/?next=${encodeURIComponent(location.pathname)}`;
      return;
    }
    setUser(u);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return user;
}

/** Re-run a loader every `ms` while the page is open (queues, kiosk, TV). */
export function usePoll(fn: () => void, ms: number, deps: unknown[] = []) {
  useEffect(() => {
    fn();
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
