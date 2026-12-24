import "./setup.ts";
import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import { before, beforeEach, test } from "node:test";
import { app } from "../src/app.tsx";
import { all, migrate, now, one, run, setSetting } from "../src/db.ts";
import { checkPassword, hashPassword, issueCode, passwordProblem, visitor } from "../src/lib/auth.ts";

const O = "http://localhost:3000", PW = "mitti-ka-ghada-27";
const post = (p: string, data: Record<string, string>, headers: Record<string, string> = { origin: O }) => app.request(p, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(data) });
const cookie = (r: Response) => r.headers.get("set-cookie") ?? "";
const sid = (r: Response) => /sid=([^;]+)/.exec(cookie(r))?.[1] ?? "";
const user = async (email: string, role = "reader", hash?: string) => (await run("insert into users(email,password_hash,name,role,email_verified,created_at) values(?,?,?,?,1,?)", email, hash ?? (await hashPassword(PW)), "Test", role, now())).id;
const SQL = ["' OR '1'='1", "' OR 1=1 --", "admin@example.com'--", "\" OR \"\"=\"", "'; DROP TABLE users; --", "' UNION SELECT * FROM users --", "\\' OR 1=1 #", "1; UPDATE users SET role='admin'"];
const XSS = ['"><script>alert(1)</script>', "<img src=x onerror=alert(1)>", "'><svg/onload=alert(1)>", "javascript:alert(1)", '" autofocus onfocus="alert(1)'];
const unsafe = /<script>alert|<img src=x|<svg\/onload|" autofocus onfocus="alert/;

before(async () => { await migrate(); await user("admin@example.com", "admin"); await user("reader@example.com"); });
beforeEach(() => run("delete from limits"));

test("SQL in any login field signs nobody in and changes nothing", async () => {
  const state = async () => JSON.stringify([await all("select id,email,role,password_hash from users order by id"), (await one("select count(*) n from sessions"))!.n]);
  const was = await state();
  for (const s of SQL) {
    for (const data of [{ email: s, password: PW }, { email: "admin@example.com", password: s }, { email: s, password: s }]) {
      await run("delete from limits"); const r = await post("/login", data);
      assert.equal(r.status, 401, JSON.stringify(data)); assert.equal(sid(r), "");
    }
    assert.equal(sid(await post("/login/verify", { email: "admin@example.com", purpose: s, code: s })), "");
    for (const p of ["/login/code", "/forgot"]) assert.ok((await post(p, { email: s })).status < 500);
    assert.ok((await post("/reset", { email: s, code: s, password: PW })).status === 401);
    for (const p of [`/search?q=`, `/tag/`, `/news/`, `/author/`, `/invite/`, `/login?next=`]) assert.ok((await app.request(p + encodeURIComponent(s))).status < 500, p + s);
    assert.equal((await app.request("/account", { headers: { cookie: `sid=${encodeURIComponent(s)}` } })).status, 302);
  }
  assert.equal(await state(), was);
});
test("scripts typed into the login pages come back as plain text", async () => {
  for (const x of XSS) {
    await run("delete from limits");
    for (const r of [await post("/login", { email: x, password: "x", next: x }), await post("/login/code", { email: x, next: x }), await post("/login/verify", { email: x, code: x, next: x, purpose: "login" }), await post("/signup", { email: x, name: x, password: "x" }), await post("/forgot", { email: x }), await app.request(`/login?next=${encodeURIComponent(x)}`), await app.request(`/search?q=${encodeURIComponent(x)}`)]) {
      const h = await r.text(); assert.ok(!unsafe.test(h), x); assert.doesNotMatch(h, /(href|src|action|formaction)="javascript:|name="next" value="(?!\/)/i, x);
    }
  }
});
test("login never sends people to another site", async () => {
  for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/ok\n//evil.example", "javascript:alert(1)"]) assert.equal((await post("/login", { email: "reader@example.com", password: PW, next })).headers.get("location"), "/account", next);
});
test("the database holds only hashes of passwords, codes and sign-ins", async () => {
  const r = await post("/login", { email: "reader@example.com", password: PW }), code = await issueCode("reader@example.com", "reset");
  assert.equal(r.status, 303); assert.match(cookie(r), /HttpOnly/); assert.match(cookie(r), /SameSite=Lax/); assert.match(code, /^\d{8}$/);
  let dump = "";
  for (const t of await all("select name from sqlite_master where type='table' and name in ('users','sessions','codes','outbox','audit','limits')")) dump += JSON.stringify(await all(`select * from ${t.name}`));
  assert.ok(dump.includes("scrypt$16384$8$5$")); for (const secret of [PW, sid(r), code]) assert.ok(!dump.includes(secret));
  const [a, b] = [await hashPassword(PW), await hashPassword(PW)];
  assert.notEqual(a, b, "each hash has its own salt"); assert.ok(await checkPassword(PW, a)); assert.ok(!(await checkPassword(PW + "x", a))); assert.ok(!(await checkPassword("", null)));
});
test("an older password hash still works and is made stronger at the next login", async () => {
  const salt = randomBytes(16); await user("old@example.com", "reader", `${salt.toString("hex")}:${scryptSync(PW, salt, 64).toString("hex")}`);
  const hash = async () => (await one("select password_hash h from users where email='old@example.com'"))!.h;
  const was = await hash(); assert.equal((await post("/login", { email: "old@example.com", password: "wrong-one-1" })).status, 401); assert.equal(await hash(), was);
  for (let i = 0; i < 2; i++) { assert.equal((await post("/login", { email: "old@example.com", password: PW })).status, 303); assert.match(await hash(), /^scrypt\$16384\$8\$5\$/); }
});
test("easy passwords are refused", () => {
  for (const p of ["short", "password123", "Password@2026", "1234567890", "0987654321", "aaaaaaaaaaaa", "qwertyuiop", "admin12345", "jaishreeram1", "x".repeat(201)]) assert.ok(passwordProblem(p), p);
  assert.ok(passwordProblem("ramkumar99", "ramkumar@example.com"));
  for (const p of [PW, "long-password-1", "नदी किनारे पुराना घर", "k9#Vt2!mQx7z"]) assert.equal(passwordProblem(p, "ramkumar@example.com"), "", p);
});
test("password guessing is stopped", async () => {
  for (let i = 0; i < 8; i++) assert.equal((await post("/login", { email: "admin@example.com", password: `guess-${i}` })).status, 401);
  assert.equal((await post("/login", { email: "admin@example.com", password: PW })).status, 429);
  assert.ok((await one("select count(*) n from audit where action='account.sign_in_failed'"))!.n >= 8);
  assert.equal(visitor("2001:db8:1:2:aaaa::1"), visitor("2001:0db8:0001:0002:bbbb:0:0:9")); assert.notEqual(visitor("2001:db8:1:2::1"), visitor("2001:db8:1:3::1")); assert.equal(visitor("::ffff:203.0.113.7"), "203.0.113.7"); assert.equal(visitor("203.0.113.7"), "203.0.113.7");
});
test("the forms do not reveal who has an account", async () => {
  for (const p of ["/login/code", "/forgot"]) { const page = async (email: string) => (await (await post(p, { email })).text()).replaceAll(email, ""); assert.equal(await page("reader@example.com"), await page("nobody@example.com"), p); }
});
test("staff sign-ins end after a week, and signing out everywhere ends them all", async () => {
  const age = (r: Response) => Number(/Max-Age=(\d+)/.exec(cookie(r))![1]) / 86400;
  const one1 = await post("/login", { email: "admin@example.com", password: PW }), two = await post("/login", { email: "admin@example.com", password: PW });
  assert.equal(age(one1), 7); assert.equal(age(await post("/login", { email: "reader@example.com", password: PW })), 30);
  assert.notEqual(sid(one1), sid(two)); const open = async (r: Response) => (await app.request("/account", { headers: { cookie: `sid=${sid(r)}` } })).status;
  assert.equal(await open(two), 200);
  await post("/account/logout-all", {}, { origin: O, cookie: `sid=${sid(one1)}` });
  assert.equal(await open(one1), 302); assert.equal(await open(two), 302);
});
test("forms from other sites and oversized requests are refused", async () => {
  const data = { email: "reader@example.com", password: PW };
  for (const h of [{ origin: "https://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }] as Record<string, string>[]) assert.equal((await post("/login", data, h)).status, 403);
  const r = await post("/login", { ...data, extra: "x".repeat(150_000) }); assert.equal(r.status, 413); assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});
test("private pages keep the strict script rules even when ads are on", async () => {
  await setSetting("ads_enabled", "1");
  for (const p of ["/login", "/signup", "/forgot", "/invite/x", "/account", "/contact"]) {
    const h = (await app.request(p)).headers; assert.match(h.get("content-security-policy")!, /script-src 'self';/, p); assert.equal(h.get("x-frame-options"), "SAMEORIGIN");
  }
  assert.doesNotMatch((await app.request("/")).headers.get("content-security-policy")!, /script-src/);
  await setSetting("ads_enabled", "0");
});
