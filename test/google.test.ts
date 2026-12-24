import "./setup.ts";
import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";
import { app } from "../src/app.tsx";
import { migrate, now, one, run } from "../src/db.ts";

const real = globalThis.fetch;
/** Goes through the whole sign-in with a pretend Google that answers with these claims. */
async function google(claims: object, { state, next = "" }: { state?: string; next?: string } = {}) {
  const start = await app.request(`/auth/google${next && `?next=${encodeURIComponent(next)}`}`), to = new URL(start.headers.get("location")!);
  assert.equal(to.origin, "https://accounts.google.com"); assert.equal(to.searchParams.get("redirect_uri"), "http://localhost:3000/auth/google/callback");
  const all = { aud: "test-client", iss: "https://accounts.google.com", exp: now() / 1000 + 600, email_verified: true, ...claims };
  globalThis.fetch = async () => Response.json({ id_token: `x.${Buffer.from(JSON.stringify(all)).toString("base64url")}.x` });
  return app.request(`/auth/google/callback?code=c&state=${state ?? to.searchParams.get("state")}`, { headers: { cookie: start.headers.get("set-cookie")!.split(";")[0] } });
}
const person = (email: string) => one("select * from users where email=?", email);
const signedIn = (r: Response) => /(^|, )sid=[^;]/.test(r.headers.get("set-cookie") ?? "");
before(() => migrate());
afterEach(() => { globalThis.fetch = real; });

test("the login and signup pages offer Google", async () => { for (const p of ["/login", "/signup"]) assert.match(await (await app.request(p)).text(), /href="\/auth\/google/, p); });
test("the owner named in the settings becomes an admin with Google, and only then", async () => {
  await run("insert into users(email,name,role,email_verified,terms_at,created_at) values('the.owner@gmail.com','Owner','reader',1,1,1)");
  assert.equal((await google({ sub: "9", email: "the.owner@gmail.com", email_verified: false })).status, 400); assert.equal((await person("the.owner@gmail.com"))!.role, "reader");
  const r = await google({ sub: "1", email: "The.Owner@gmail.com" });
  assert.ok(signedIn(r)); assert.equal(r.headers.get("location"), "/workspace");
  const u = (await person("the.owner@gmail.com"))!; assert.equal(u.role, "admin"); assert.ok(u.slug);
  assert.ok(await one("select 1 from audit where action='user.role' and user_id=?", u.id));
  await google({ sub: "1", email: "the.owner@gmail.com" }); assert.equal((await one("select count(*) n from audit where action='user.role'"))!.n, 1);
});
test("dots in a Gmail address do not matter, but every other difference does", async () => {
  await google({ sub: "2", email: "theowner@gmail.com", name: "Dotless" }); assert.equal((await person("theowner@gmail.com"))!.role, "admin");
  for (const [i, email] of ["the.owner@example.com", "the.owner1@gmail.com", "the.owner@gmail.com.example.com", "someone@example.com"].entries()) { const r = await google({ sub: `n${i}`, email }); assert.ok(signedIn(r)); assert.equal(r.headers.get("location"), "/account/complete"); assert.equal((await person(email))!.role, "reader", email); }
});
test("forged or closed Google sign-ins are refused", async () => {
  await run("insert into users(email,name,role,disabled,email_verified,created_at) values('closed@example.com','X','reader',1,1,1)");
  for (const [claims, opts] of [[{}, { state: "guess" }], [{ aud: "other-site" }, {}], [{ iss: "https://evil.example" }, {}], [{ exp: 1 }, {}], [{ sub: "c", email: "closed@example.com" }, {}]] as [object, object][]) {
    const r = await google({ sub: "3", email: "the.owner@gmail.com", ...claims }, opts); assert.equal(r.status, 400, JSON.stringify(claims)); assert.ok(!signedIn(r));
  }
  assert.equal((await google({ sub: "1", email: "the.owner@gmail.com" }, { next: "https://evil.example" })).headers.get("location"), "/workspace");
});
