import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { config, isHttps } from "../config.ts";
import { all, now, one, run, type Row } from "../db.ts";
import { slugify } from "./text.ts";

const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("base64url");

export type Role = "reader" | "writer" | "editor" | "admin";
export const ROLES: Role[] = ["reader", "writer", "editor", "admin"];
export const atLeast = (u: Row | null | undefined, role: Role) => !!u && ROLES.indexOf(u.role) >= ROLES.indexOf(role);

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scryptAsync(pw.normalize("NFKC"), salt, 64)).toString("hex")}`;
}
const DUMMY = `${"00".repeat(16)}:${"00".repeat(64)}`;
export async function checkPassword(pw: string, stored: string | null | undefined) {
  const [s, h] = (stored || DUMMY).split(":");
  const got = await scryptAsync(pw.normalize("NFKC"), Buffer.from(s, "hex"), 64);
  return timingSafeEqual(got, Buffer.from(h, "hex")) && !!stored;
}
export const passwordProblem = (pw: string) => (pw.length < 10 ? "पासवर्ड कम से कम 10 अक्षर का रखें।" : pw.length > 200 ? "पासवर्ड बहुत लंबा है।" : "");
export const validEmail = (e: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) && e.length < 200;

/* ---------- sessions ---------- */
const COOKIE = isHttps ? "__Host-sid" : "sid";
const DAYS = 30;
export async function startSession(c: Context, userId: number) {
  const t = token();
  await run("insert into sessions(token_hash,user_id,created_at,expires_at) values(?,?,?,?)", sha(t), userId, now(), now() + DAYS * 864e5);
  await run("update users set last_login_at=? where id=?", now(), userId);
  await run("delete from sessions where expires_at<?", now());
  setCookie(c, COOKIE, t, { httpOnly: true, secure: isHttps, sameSite: "Lax", path: "/", maxAge: DAYS * 86400 });
}
export async function endSession(c: Context) {
  const t = getCookie(c, COOKIE);
  if (t) await run("delete from sessions where token_hash=?", sha(t));
  deleteCookie(c, COOKIE, { path: "/", secure: isHttps });
}
export const loadUser: MiddlewareHandler = async (c, next) => {
  const t = getCookie(c, COOKIE);
  c.set("user", t ? ((await one("select u.* from sessions s join users u on u.id=s.user_id where s.token_hash=? and s.expires_at>? and u.disabled=0", sha(t), now())) ?? null) : null);
  await next();
};
export const requireRole = (role: Role): MiddlewareHandler => async (c, next) => {
  const u = c.get("user") as Row | null;
  if (!u) return c.req.method === "GET" ? c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`) : c.text("Please sign in again.", 401);
  if (!atLeast(u, role)) return c.text("आपके खाते को इस पेज की अनुमति नहीं है।", 403);
  await next();
};

/* ---------- one-time codes ---------- */
export async function issueCode(email: string, purpose: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await run("delete from codes where (email=? and purpose=?) or expires_at<?", email, purpose, now());
  await run("insert into codes(email,purpose,code_hash,expires_at,created_at) values(?,?,?,?,?)", email, purpose, sha(`${email}:${purpose}:${code}`), now() + 10 * 60e3, now());
  return code;
}
export async function useCode(email: string, purpose: string, code: string): Promise<boolean> {
  // Counting the attempt first keeps parallel guesses within the limit.
  const r = await one("update codes set attempts=attempts+1 where email=? and purpose=? and expires_at>? and attempts<5 returning id, code_hash", email, purpose, now());
  if (!r || r.code_hash !== sha(`${email}:${purpose}:${code.replace(/\D/g, "")}`)) return false;
  return (await run("delete from codes where id=?", r.id)).changes === 1;
}

/* ---------- rate limits (per process) ---------- */
const hits = new Map<string, { n: number; until: number }>();
export function limited(key: string, max: number, windowMs: number): boolean {
  const t = now();
  if (hits.size > 5000) for (const [k, v] of hits) if (v.until < t) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.until < t) { hits.set(key, { n: 1, until: t + windowMs }); return false; }
  return ++h.n > max;
}
export function clientIp(c: Context): string {
  if (config.trustProxy) { const x = c.req.header("x-forwarded-for"); if (x) return x.split(",").at(-1)!.trim(); }
  return (c.env as any)?.incoming?.socket?.remoteAddress ?? "local";
}

/* ---------- users ---------- */
export async function uniqueUserSlug(name: string): Promise<string> {
  const base = slugify(name);
  const taken = new Set((await all("select slug from users where slug=? or slug like ?", base, `${base}-%`)).map((r) => r.slug));
  for (let i = 1; ; i++) { const s = i === 1 ? base : `${base}-${i}`; if (!taken.has(s)) return s; }
}
export async function createInvite(email: string, role: Role, by: number | null): Promise<string> {
  const t = token();
  await run("delete from invites where email=? and used_at is null", email);
  await run("insert into invites(token_hash,email,role,invited_by,expires_at,created_at) values(?,?,?,?,?,?)", sha(t), email, role, by, now() + 7 * 864e5, now());
  return `${config.siteUrl}/invite/${t}`;
}
