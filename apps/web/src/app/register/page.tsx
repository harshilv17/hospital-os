"use client";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Card, Field, inputCls } from "@/components/ui";
import { api, homeFor, session, type User } from "@/lib/api";

export default function Register() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      const r = await api<{ token: string; user: User }>("/auth/register", f);
      session.set(r.token, r.user);
      location.href = homeFor.patient;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md p-7">
      <h1 className="font-display text-3xl font-semibold">Create your account</h1>
      <p className="mt-1 text-stone-600">Visited before as a walk-in? Use the same number and your past visits will appear.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <Field label="Full name">
          <input name="name" autoComplete="name" required minLength={2} className={inputCls} />
        </Field>
        <Field label="Mobile number">
          <input name="phone" inputMode="numeric" autoComplete="tel" pattern="[6-9][0-9]{9}" maxLength={10} required className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Age">
            <input name="age" type="number" min={0} max={120} required className={inputCls} />
          </Field>
          <Field label="Gender">
            <select name="gender" required className={inputCls} defaultValue="">
              <option value="" disabled>
                Select
              </option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </Field>
        </div>
        <Field label="Password" hint="At least 8 characters.">
          <input name="password" type="password" autoComplete="new-password" minLength={8} required className={inputCls} />
        </Field>
        <Alert>{error}</Alert>
        <Button disabled={busy} className="w-full">
          {busy ? "Creating…" : "Create account"}
        </Button>
      </form>
      <p className="mt-5 text-sm text-stone-600">
        Already registered?{" "}
        <Link href="/login/" className="font-semibold text-teal-800 underline-offset-2 hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
