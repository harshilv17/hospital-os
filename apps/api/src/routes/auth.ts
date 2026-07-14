import { Router } from "express";
import { z } from "zod";
import { one } from "../db/index.js";
import { auth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { hashPassword, signToken, verifyPassword, type AuthUser } from "../services/auth.js";

export const authRoutes = Router();

const phone = z.string().regex(/^[6-9]\d{9}$/, "enter a 10-digit Indian mobile number");

const Register = z.object({
  name: z.string().trim().min(2).max(80),
  phone,
  password: z.string().min(8).max(100),
  age: z.coerce.number().int().min(0).max(120),
  gender: z.enum(["female", "male", "other"]),
});

authRoutes.post("/register", async (req, res) => {
  const b = Register.parse(req.body);
  // A walk-in patient already has a row with no password: registering claims it, keeping their visits.
  const user = await one<AuthUser>(
    `insert into users (role, name, phone, password_hash, age, gender)
     values ('patient', $1, $2, $3, $4, $5)
     on conflict (phone) do update
       set name = excluded.name, password_hash = excluded.password_hash, age = excluded.age, gender = excluded.gender
       where users.password_hash = '' and users.role = 'patient'
     returning id, role, name`,
    [b.name, b.phone, hashPassword(b.password), b.age, b.gender],
  );
  if (!user) throw new HttpError(409, "This number is already registered. Please sign in.");
  res.status(201).json({ token: signToken(user), user });
});

authRoutes.post("/login", async (req, res) => {
  const b = z.object({ phone, password: z.string().min(1) }).parse(req.body);
  const row = await one<AuthUser & { password_hash: string }>(
    "select id, role, name, password_hash from users where phone = $1",
    [b.phone],
  );
  if (!row || !verifyPassword(b.password, row.password_hash)) throw new HttpError(401, "Wrong number or password.");
  const user: AuthUser = { id: row.id, role: row.role, name: row.name };
  res.json({ token: signToken(user), user });
});

authRoutes.get("/me", auth(), (req, res) => res.json({ user: req.user }));
