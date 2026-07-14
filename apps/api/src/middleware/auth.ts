import type { NextFunction, Request, Response } from "express";
import { readToken, type AuthUser, type Role } from "../services/auth.js";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Require a signed-in user, optionally with one of the given roles. */
export const auth =
  (...roles: Role[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    try {
      req.user = readToken(token);
    } catch {
      return res.status(401).json({ error: "Please sign in again." });
    }
    if (roles.length && !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "You do not have access to this." });
    }
    next();
  };
