import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";

export type Role = "patient" | "reception" | "doctor" | "pharmacy" | "lab" | "owner";
export interface AuthUser {
  id: number;
  role: Role;
  name: string;
}

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) throw new Error("JWT_SECRET must be set (32+ chars)");
  return s;
};

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false; // walk-in patient with no password yet
  const a = Buffer.from(hash, "hex");
  const b = scryptSync(pw, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signToken(u: AuthUser): string {
  return jwt.sign(u, secret(), { algorithm: "HS256", expiresIn: "7d" });
}

export function readToken(token: string): AuthUser {
  const { id, role, name } = jwt.verify(token, secret(), { algorithms: ["HS256"] }) as AuthUser;
  return { id, role, name };
}

/** Short code printed under the booking QR; typed at the kiosk if the camera fails. */
export const checkinCode = () => randomBytes(4).toString("hex").toUpperCase();
