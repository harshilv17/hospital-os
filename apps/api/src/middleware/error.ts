import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

/** Thrown for expected failures; the message is safe to show the user. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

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
  // unique_violation: someone took the slot first
  if ((err as { code?: string })?.code === "23505") {
    return res.status(409).json({ error: "That slot was just taken. Please pick another." });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong." });
}
