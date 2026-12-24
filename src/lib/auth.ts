import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { proxyIp } from "#platform";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { config, isHttps } from "../config.ts";
import { all, audit, now, one, run, type Row } from "../db.ts";
import { slugify } from "./text.ts";

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("base64url");

export type Role = "reader" | "writer" | "editor" | "admin";
export const ROLES: Role[] = ["reader", "writer", "editor", "admin"];
export const atLeast = (u: Row | null | undefined, role: Role) => !!u && ROLES.indexOf(u.role) >= ROLES.indexOf(role);

/* Passwords are never stored, only a salted scrypt hash that cannot be turned back. The cost is one OWASP recommends (N=2^14, r=8, p=5).
   It is written into each hash, so it can be raised later without locking anyone out. */
const COST = { N: 16384, r: 8, p: 5 };
const derive = (pw: string, salt: Buffer, o: typeof COST) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, 64, o, (e, key) => (e ? no(e) : ok(key))));
const pack = (salt: Buffer, key: Buffer) => `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString("hex")}$${key.toString("hex")}`;
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return pack(salt, await derive(pw, salt, COST));
}
const DUMMY = pack(Buffer.alloc(16), Buffer.alloc(64));
/** An unknown account costs the same work as a real one, so the answer time gives nothing away. */
export async function checkPassword(pw: string, stored: string | null | undefined) {
  const v = stored || DUMMY;
  // Hashes from before this format are "salt:key" at a fifth of the cost. The other four fifths are spent anyway, to keep the time the same.
  const old = !v.startsWith("scrypt$"), [N, r, p, salt, key] = old ? ["16384", "8", "1", ...v.split(":")] : v.split("$").slice(1);
  if (old) await derive(pw, Buffer.alloc(16), { ...COST, p: 4 });
  const got = await derive(pw, Buffer.from(salt, "hex"), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(got, Buffer.from(key, "hex")) && !!stored;
}
export const needsRehash = (stored: string) => !stored.startsWith(`scrypt$${COST.N}$${COST.r}$${COST.p}$`);

const COMMON = /^(password|passw0rd|qwerty|qwertyuiop|asdfghjkl|zxcvbnm|letmein|welcome|admin|administrator|iloveyou|india|bharat|krishna|ganesh|jaishreeram|hindustan|cricket|sachin|latestnews|naivebit|newsroom|abcdef|abc)+[\W_]*\d*[\W_]*$/;
/** Passwords that guessing programs try first. */
function easyToGuess(pw: string, email: string) {
  const p = pw.toLowerCase(), name = email.split("@")[0].toLowerCase();
  let steps = 0;
  for (let i = 1; i < p.length; i++) { const d = p.charCodeAt(i) - p.charCodeAt(i - 1); if (Math.abs(d) <= 1 || (p[i] === "0" && p[i - 1] === "9")) steps++; }
  return new Set(p).size < 5 || steps >= p.length - 3 || COMMON.test(p) || (name.length >= 4 && p.includes(name) && p.replace(name, "").length < 6);
}
export const passwordProblem = (pw: string, email = "") => (pw.length < 10 ? "पासवर्ड कम से कम 10 अक्षर का रखें।" : pw.length > 200 ? "पासवर्ड बहुत लंबा है।" : easyToGuess(pw, email) ? "यह पासवर्ड आसानी से पकड़ा जा सकता है। कुछ अलग शब्द और अंक मिलाकर रखें।" : "");
export const validEmail = (e: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) && e.length < 200;

/* ---------- sessions ---------- */
const COOKIE = isHttps ? "__Host-sid" : "sid";
/** Staff can publish and see readers' addresses, so their sign-ins end sooner. */
const DAYS = 30, STAFF_DAYS = 7;
export async function startSession(c: Context, userId: number) {
  const t = token(), u = await one("select role from users where id=?", userId), days = atLeast(u, "writer") ? STAFF_DAYS : DAYS;
  await run("insert into sessions(token_hash,user_id,created_at,expires_at) values(?,?,?,?)", sha(t), userId, now(), now() + days * 864e5);
  if (atLeast(u, "writer")) await audit(userId, "account.sign_in");
  await run("update users set last_login_at=? where id=?", now(), userId);
  await run("delete from sessions where expires_at<?", now());
  setCookie(c, COOKIE, t, { httpOnly: true, secure: isHttps, sameSite: "Lax", path: "/", maxAge: days * 86400 });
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
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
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

/* ---------- rate limits ---------- */
/** Counts one more try and says whether that is too many. Kept in the database, so a restart does not reset it. The key is hashed: it can hold an address. */
export async function limited(key: string, max: number, windowMs: number): Promise<boolean> {
  const t = now();
  const r = await one("insert into limits(key,n,until) values(?,1,?) on conflict(key) do update set n=case when until<? then 1 else n+1 end, until=case when until<? then excluded.until else until end returning n", sha(key), t + windowMs, t, t);
  return r!.n > max;
}
/** One IPv6 customer holds a whole /64 block of addresses, so the block counts as one visitor. */
export function visitor(ip: string): string {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4 || !ip.includes(":")) return v4?.[1] ?? ip;
  const [head, tail] = ip.toLowerCase().split("::"), a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
  const all8 = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all8.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}
export const clientIp = (c: Context): string => visitor(proxyIp((n) => c.req.header(n)) ?? (c.env as any)?.incoming?.socket?.remoteAddress ?? "local");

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
