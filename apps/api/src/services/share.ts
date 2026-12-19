import { createHmac, timingSafeEqual } from "node:crypto";

/** Login-free links sent on WhatsApp: a signed token naming one visit or one discharge. */
export type Shared = { k: "visit" | "discharge"; id: number };

const LINK_DAYS = 30;
const KIND = { visit: "v", discharge: "d" } as const;

export const webUrl = () => (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

// Short on purpose: a 200-character JWT in a WhatsApp message looks like spam. 96-bit HMAC is plenty for a link.
const sign = (payload: string) => createHmac("sha256", process.env.JWT_SECRET!).update(`share:${payload}`).digest("base64url").slice(0, 16);

export function shareToken(s: Shared, now = Date.now()): string {
  const payload = `${KIND[s.k]}${s.id.toString(36)}.${Math.floor(now / 1000 + LINK_DAYS * 86_400).toString(36)}`;
  return `${payload}.${sign(payload)}`;
}

export const shareLink = (s: Shared) => `${webUrl()}/v/?t=${shareToken(s)}`;

export function readShare(token: string, now = Date.now()): Shared {
  const m = token.match(/^([vd])([0-9a-z]+)\.([0-9a-z]+)\.([\w-]{16})$/);
  if (!m) throw new Error("bad link");
  const expected = Buffer.from(sign(`${m[1]}${m[2]}.${m[3]}`));
  if (!timingSafeEqual(expected, Buffer.from(m[4]))) throw new Error("bad link");
  if (parseInt(m[3], 36) * 1000 < now) throw new Error("expired link");
  return { k: m[1] === "v" ? "visit" : "discharge", id: parseInt(m[2], 36) };
}
