import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

/** Thrown for expected failures; the message is safe to show the user. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const UNIQUE_MESSAGES: Record<string, string> = {
  appointments_live_slot: "That slot was just taken. Please pick another.",
  admissions_live_bed: "That bed was just taken. Please pick another.",
  admissions_live_patient: "This patient is already admitted.",
  medicines_name_key: "A medicine with this name already exists.",
  bills_consultation_id_key: "This prescription is already billed.",
};

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  }
  // body-parser errors (bad JSON, too large) carry a safe 4xx status
  const e = err as { status?: number; expose?: boolean };
  if (e?.expose && e.status && e.status < 500) {
    return res.status(e.status).json({ error: e.status === 413 ? "File is too large." : "Invalid request." });
  }
  // unique_violation: two people raced for the same slot, bed, etc.
  const pgErr = err as { code?: string; constraint?: string };
  if (pgErr?.code === "23505") {
    return res.status(409).json({ error: UNIQUE_MESSAGES[pgErr.constraint ?? ""] ?? "This already exists." });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong." });
}
