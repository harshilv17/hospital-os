"use client";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Card, Field, inputCls } from "@/components/ui";
import { api, homeFor, nextPath, session, type User } from "@/lib/api";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const r = await api<{ token: string; user: User }>("/auth/login", { phone: f.get("phone"), password: f.get("password") });
      session.set(r.token, r.user);
      location.href = r.user.role === "patient" ? nextPath(homeFor.patient) : homeFor[r.user.role];
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md p-7">
      <h1 className="font-display text-3xl font-semibold">Sign in</h1>
      <p className="mt-1 text-stone-600">Patients and hospital staff.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <Field label="Mobile number">
          <input name="phone" inputMode="numeric" autoComplete="tel" pattern="[6-9][0-9]{9}" maxLength={10} required className={inputCls} />
        </Field>
        <Field label="Password">
          <input name="password" type="password" autoComplete="current-password" required className={inputCls} />
        </Field>
        <Alert>{error}</Alert>
        <Button disabled={busy} className="w-full">
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="mt-5 text-sm text-stone-600">
        New patient?{" "}
        <Link href="/register/" className="font-semibold text-teal-800 underline-offset-2 hover:underline">
          Create an account
        </Link>
      </p>
    </Card>
  );
}
