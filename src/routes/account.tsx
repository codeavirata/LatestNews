import { createHash, randomBytes } from "node:crypto";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { config, isHttps } from "../config.ts";
import { all, audit, categories, now, one, run, settings, type Row } from "../db.ts";
import type { Env } from "../types.ts";
import { atLeast, checkPassword, clientIp, endSession, hashPassword, issueCode, limited, needsRehash, passwordProblem, sha, startSession, uniqueUserSlug, useCode, validEmail } from "../lib/auth.ts";
import { emailReady, mailLayout, sendMail } from "../lib/email.ts";
import { parseList } from "../lib/text.ts";
import { Area, Check, Field, Pick, Submit } from "../views/form.tsx";
import { Heading, Page } from "../views/layout.tsx";
import { page } from "../views/render.ts";
import { subscribe } from "./public.tsx";

export const account = new Hono<Env>();
const form = async (c: Context) => { const b = await c.req.parseBody({ all: true }); return { raw: b, get: (k: string, n = 200) => String([b[k]].flat()[0] ?? "").trim().slice(0, n), list: (k: string) => [b[k] ?? []].flat().map(String) }; };
/** Staff land in the newsroom unless they were on their way somewhere else. */
const land = (next: string, u: Row) => (next === "/account" && atLeast(u, "writer") ? "/workspace" : next);
/** Only paths on this site, so a crafted link cannot send people elsewhere after sign-in. */
const safeNext = (n: string | undefined) => (n && /^\/(?![/\\])[^\s\\]*$/.test(n) ? n : "/account");

const Shell = async ({ title, path, user, msg, err, children }: any) => (
  <Page title={title} path={path} user={user} noindex rail={false}>
    <div className={user ? "panel sheet" : "panel sheet narrow"}>
      <Heading h1>{title}</Heading>
      {msg && <Banner status="info" title={msg} />}{err && <Banner status="error" title={err} />}
      {children}
    </div>
  </Page>
);
async function mailCode(email: string, purpose: string) {
  const s = await settings(), code = await issueCode(email, purpose);
  await sendMail(email, `${s.site_name}: आपका कोड`, mailLayout(s.site_name, `<p>आपका एक बार का कोड है:</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">${code}</p><p>यह 10 मिनट तक चलेगा। इसे किसी को न बताएं। अगर आपने यह नहीं मांगा, तो इस ईमेल को छोड़ दें।</p>`), { secret: code });
}
/** Sends without keeping the page waiting: a slower answer would show that the account exists. */
const mailLater = (email: string, purpose: string) => void mailCode(email, purpose).catch((e) => console.error("mail", e));
/** Tells the owner, in case it was not them. */
async function mailChanged(email: string) {
  const s = await settings();
  await sendMail(email, `${s.site_name}: पासवर्ड बदल गया`, mailLayout(s.site_name, `<p>आपके खाते का पासवर्ड अभी बदला गया है। अगर यह आपने नहीं किया, तो तुरंत <a href="${config.siteUrl}/forgot">नया पासवर्ड बनाएं</a>।</p>`));
}
const BAD = "ईमेल या पासवर्ड सही नहीं है।";
const SLOW = "बहुत सारी कोशिशें हुईं। 15 मिनट बाद फिर कोशिश करें।";

const Google = ({ next }: { next?: string }) => (config.googleClientId ? <Button size="lg" width="100%" label="Google से जारी रखें" href={`/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`} /> : null);

/* ---------- login ---------- */
const Login = (p: { next: string; err?: string; msg?: string; email?: string }) => (
  <Shell title="लॉग इन" path="/login" user={null} err={p.err} msg={p.msg}>
    <Google next={p.next} />
    <form className="form" method="post" action="/login">
      <input type="hidden" name="next" value={p.next} />
      <Field label="ईमेल" name="email" type="email" required autoComplete="username" value={p.email} />
      <Field label="पासवर्ड" name="password" type="password" autoComplete="current-password" />
      <Submit label="लॉग इन करें" />
      <button className="act" formAction="/login/code" formNoValidate>पासवर्ड के बिना, ईमेल पर कोड मंगाएं</button>
    </form>
    <p><a href="/forgot">पासवर्ड भूल गए?</a></p><p>नया खाता चाहिए? <a href="/signup">खाता बनाएं</a></p>
  </Shell>
);
const CodeForm = (p: { email: string; next: string; purpose: "login" | "signup"; err?: string }) => (
  <Shell title="कोड लिखें" path="/login" user={null} err={p.err} msg={p.err ? undefined : `${p.email} पर 8 अंकों का कोड भेजा गया है। अगर इस पते से खाता है, तो कुछ ही देर में मिल जाएगा।`}>
    <form className="form" method="post" action="/login/verify">
      <input type="hidden" name="email" value={p.email} /><input type="hidden" name="next" value={p.next} /><input type="hidden" name="purpose" value={p.purpose} />
      <Field label="कोड" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{8,9}" required hasAutoFocus />
      <Submit label="आगे बढ़ें" />
    </form>
    <p><a href="/login">दूसरा कोड मंगाएं</a></p>
  </Shell>
);
account.get("/login", (c) => (c.get("user") ? c.redirect(safeNext(c.req.query("next"))) : page(c, <Login next={safeNext(c.req.query("next"))} />)));
account.post("/login", async (c) => {
  const f = await form(c), email = f.get("email").toLowerCase(), next = safeNext(f.get("next"));
  if ((await limited(`login:${clientIp(c)}`, 20, 15 * 60e3)) || (await limited(`login:${email}`, 8, 15 * 60e3))) return page(c, <Login next={next} email={email} err={SLOW} />, 429);
  const u = await one("select * from users where email=? and disabled=0", email);
  if (!(await checkPassword(f.get("password"), u?.password_hash)) || !u) {
    if (atLeast(u, "writer")) await audit(null, "account.sign_in_failed", `user:${u!.id}`);
    return page(c, <Login next={next} email={email} err={BAD} />, 401);
  }
  if (needsRehash(u.password_hash)) await run("update users set password_hash=? where id=?", await hashPassword(f.get("password")), u.id);
  if (!u.email_verified) { await mailCode(email, "signup"); return page(c, <CodeForm email={email} next={next} purpose="signup" />); }
  // Staff accounts can publish, so they also confirm with a code whenever email works.
  if (atLeast(u, "writer") && emailReady()) { await mailCode(email, "login"); return page(c, <CodeForm email={email} next={next} purpose="login" />); }
  await startSession(c, u.id);
  return c.redirect(land(next, u), 303);
});
account.post("/login/code", async (c) => {
  const f = await form(c), email = f.get("email").toLowerCase(), next = safeNext(f.get("next"));
  if (!validEmail(email)) return page(c, <Login next={next} err="पहले अपना ईमेल लिखें।" />, 400);
  if ((await limited(`code:${clientIp(c)}`, 10, 15 * 60e3)) || (await limited(`code:${email}`, 4, 15 * 60e3))) return page(c, <Login next={next} email={email} err={SLOW} />, 429);
  if (await one("select 1 from users where email=? and disabled=0 and email_verified=1", email)) mailLater(email, "login");
  return page(c, <CodeForm email={email} next={next} purpose="login" />);
});
account.post("/login/verify", async (c) => {
  const f = await form(c), email = f.get("email").toLowerCase(), purpose = f.get("purpose") === "signup" ? "signup" : "login", next = safeNext(f.get("next"));
  if ((await limited(`verify:${clientIp(c)}`, 20, 15 * 60e3)) || !(await useCode(email, purpose, f.get("code")))) return page(c, <CodeForm email={email} next={next} purpose={purpose} err="कोड सही नहीं है या उसका समय निकल गया।" />, 401);
  const u = await one("select * from users where email=? and disabled=0", email);
  if (!u) return c.redirect("/signup", 303);
  await run("update users set email_verified=1 where id=?", u.id);
  await startSession(c, u.id);
  return c.redirect(land(next, u), 303);
});
account.post("/logout", async (c) => { await endSession(c); return c.redirect("/", 303); });

/* ---------- signup ---------- */
const JOBS = ["छात्र", "नौकरी", "सरकारी नौकरी", "कारोबार", "खेती", "शिक्षक", "घर संभालते हैं", "सेवानिवृत्त", "अन्य"];
const COUNTRIES = ["भारत", "नेपाल", "संयुक्त अरब अमीरात", "सऊदी अरब", "अमेरिका", "ब्रिटेन", "कनाडा", "ऑस्ट्रेलिया", "सिंगापुर", "मॉरिशस", "फ़िजी", "अन्य"];
const Profile = async ({ u, terms }: { u: Row; terms?: boolean }) => {
  const topics = parseList(u.topics);
  return <>
    <Field label="नाम" name="name" required maxLength={80} autoComplete="name" value={u.name} />
    <Pick label="देश" name="country" value={u.country || "भारत"} options={COUNTRIES.map((x) => [x, x])} />
    <Pick label="पेशा" name="occupation" required value={u.occupation} options={[["", "चुनें"], ...JOBS.map((x): [string, string] => [x, x])]} />
    <fieldset><legend>पसंद के विषय</legend><div className="checks">{(await categories()).map((k) => <Check key={k.slug} name="topics" value={k.slug} on={topics.includes(k.slug)}>{k.name}</Check>)}</div></fieldset>
    {terms && <><Check name="newsletter">सुबह की बड़ी ख़बरें ईमेल पर भेजें</Check>
      <Check name="terms" required>मैं <a href="/terms">शर्तें</a> और <a href="/privacy">निजता नीति</a> मानता/मानती हूं</Check></>}
  </>;
};
type Form = Awaited<ReturnType<typeof form>>;
async function profileOf(f: Form) {
  const slugs = (await categories()).map((k) => k.slug);
  return { name: f.get("name", 80), country: COUNTRIES.includes(f.get("country")) ? f.get("country") : "अन्य", occupation: JOBS.includes(f.get("occupation")) ? f.get("occupation") : "", topics: JSON.stringify(f.list("topics").filter((t) => slugs.includes(t))) };
}
const Signup = async (p: { err?: string; u?: Row }) => (
  <Shell title="खाता बनाएं" path="/signup" user={null} err={p.err}>
    <Google />
    <form className="form" method="post" action="/signup">
      <Field label="ईमेल" name="email" type="email" required autoComplete="email" value={p.u?.email} />
      <Field label="पासवर्ड" name="password" type="password" required minLength={10} autoComplete="new-password" hint="कम से कम 10 अक्षर" />
      <Profile u={p.u ?? {}} terms />
      <Submit label="खाता बनाएं" />
    </form>
    <p>पहले से खाता है? <a href="/login">लॉग इन करें</a></p>
  </Shell>
);
account.get("/signup", (c) => (c.get("user") ? c.redirect("/account") : page(c, <Signup />)));
account.post("/signup", async (c) => {
  const f = await form(c), email = f.get("email").toLowerCase(), pw = f.get("password", 300), p = await profileOf(f);
  const err = !validEmail(email) ? "ईमेल सही नहीं है।" : passwordProblem(pw, email) || (!p.name ? "अपना नाम लिखें।" : !p.occupation ? "पेशा चुनें।" : f.get("terms") !== "1" ? "खाता बनाने के लिए शर्तें मानना ज़रूरी है।" : "");
  if (err) return page(c, <Signup err={err} u={{ email, ...p }} />, 400);
  if ((await limited(`signup:${clientIp(c)}`, 8, 3600e3))) return page(c, <Signup err={SLOW} u={{ email, ...p }} />, 429);
  const hash = await hashPassword(pw), old = await one("select id,email_verified from users where email=?", email);
  if (old?.email_verified) {
    // Same screen either way, so the form does not reveal who has an account.
    const s = await settings();
    await sendMail(email, `${s.site_name}: आपका खाता पहले से है`, mailLayout(s.site_name, `<p>इस ईमेल से खाता पहले से बना है। <a href="${config.siteUrl}/login">लॉग इन करें</a> या <a href="${config.siteUrl}/forgot">नया पासवर्ड बनाएं</a>।</p>`));
  } else {
    if (old) await run("update users set password_hash=?,name=?,country=?,occupation=?,topics=?,terms_at=? where id=?", hash, p.name, p.country, p.occupation, p.topics, now(), old.id);
    else await run("insert into users(email,password_hash,name,country,occupation,topics,terms_at,created_at) values(?,?,?,?,?,?,?,?)", email, hash, p.name, p.country, p.occupation, p.topics, now(), now());
    await mailCode(email, "signup");
    if (f.get("newsletter") === "1") await subscribe(email, (await settings()).site_name);
  }
  return page(c, <CodeForm email={email} next="/account" purpose="signup" />);
});

/* ---------- password reset ---------- */
const Reset = (p: { email: string; err?: string }) => (
  <Shell title="नया पासवर्ड" path="/forgot" user={null} err={p.err} msg={p.err ? undefined : "अगर इस ईमेल से खाता है, तो कोड भेज दिया गया है।"}>
    <form className="form" method="post" action="/reset">
      <input type="hidden" name="email" value={p.email} />
      <Field label="कोड" name="code" inputMode="numeric" autoComplete="one-time-code" required />
      <Field label="नया पासवर्ड" name="password" type="password" required minLength={10} autoComplete="new-password" />
      <Submit label="पासवर्ड बदलें" />
    </form>
  </Shell>
);
account.get("/forgot", (c) => page(c, <Shell title="पासवर्ड भूल गए" path="/forgot" user={null}><form className="form" method="post" action="/forgot"><Field label="ईमेल" name="email" type="email" required autoComplete="email" /><Submit label="कोड भेजें" /></form></Shell>));
account.post("/forgot", async (c) => {
  const email = (await form(c)).get("email").toLowerCase();
  if (!(await limited(`forgot:${clientIp(c)}`, 8, 15 * 60e3)) && !(await limited(`forgot:${email}`, 3, 15 * 60e3)) && (await one("select 1 from users where email=? and disabled=0", email))) mailLater(email, "reset");
  return page(c, <Reset email={email} />);
});
account.post("/reset", async (c) => {
  const f = await form(c), email = f.get("email").toLowerCase(), pw = f.get("password", 300), bad = passwordProblem(pw, email);
  if (bad) return page(c, <Reset email={email} err={bad} />, 400);
  if ((await limited(`reset:${clientIp(c)}`, 20, 15 * 60e3)) || !(await useCode(email, "reset", f.get("code")))) return page(c, <Reset email={email} err="कोड सही नहीं है या उसका समय निकल गया।" />, 401);
  const u = await one("select id from users where email=? and disabled=0", email);
  if (!u) return c.redirect("/login", 303);
  await run("update users set password_hash=?,email_verified=1 where id=?", await hashPassword(pw), u.id);
  await run("delete from sessions where user_id=?", u.id);
  await audit(u.id, "account.password_reset"); await mailChanged(email);
  return page(c, <Login next="/account" email={email} msg="पासवर्ड बदल गया। अब लॉग इन करें।" />);
});

/* ---------- invites ---------- */
const findInvite = (t: string) => one("select * from invites where token_hash=? and used_at is null and expires_at>?", sha(t), now());
const Invite = (p: { inv: Row; t: string; err?: string }) => (
  <Shell title="टीम का न्योता" path="/invite" user={null} err={p.err}>
    <p className="lede">{p.inv.email} के लिए {({ reader: "पाठक", writer: "लेखक", editor: "संपादक", admin: "एडमिन" } as any)[p.inv.role]} का खाता।</p>
    <form className="form" method="post" action={`/invite/${p.t}`}>
      <Field label="नाम" name="name" required maxLength={80} autoComplete="name" />
      <Field label="पासवर्ड" name="password" type="password" required minLength={10} autoComplete="new-password" hint="कम से कम 10 अक्षर" />
      <Check name="terms" required>मैं <a href="/terms">शर्तें</a> और <a href="/privacy">निजता नीति</a> मानता/मानती हूं</Check>
      <Submit label="खाता शुरू करें" />
    </form>
  </Shell>
);
const Expired = () => <Shell title="न्योता काम नहीं कर रहा" path="/invite" user={null}><p>यह लिंक इस्तेमाल हो चुका है या इसका समय निकल गया। एडमिन से नया न्योता मांगें।</p></Shell>;
account.get("/invite/:t", async (c) => { const inv = await findInvite(c.req.param("t")); return inv ? page(c, <Invite inv={inv} t={c.req.param("t")} />) : page(c, <Expired />, 404); });
account.post("/invite/:t", async (c) => {
  const t = c.req.param("t"), inv = await findInvite(t), f = await form(c);
  if (!inv) return page(c, <Expired />, 404);
  const err = passwordProblem(f.get("password", 300), inv.email) || (!f.get("name") ? "अपना नाम लिखें।" : f.get("terms") !== "1" ? "शर्तें मानना ज़रूरी है।" : "");
  if (err) return page(c, <Invite inv={inv} t={t} err={err} />, 400);
  const name = f.get("name", 80), hash = await hashPassword(f.get("password", 300)), slug = await uniqueUserSlug(name);
  if (!(await run("update invites set used_at=? where token_hash=? and used_at is null", now(), sha(t))).changes) return page(c, <Expired />, 404);
  await run(`insert into users(email,password_hash,name,role,slug,email_verified,terms_at,created_at) values(?,?,?,?,?,1,?,?)
    on conflict(email) do update set password_hash=excluded.password_hash,name=excluded.name,role=excluded.role,slug=coalesce(slug,excluded.slug),email_verified=1,terms_at=excluded.terms_at`, inv.email, hash, name, inv.role, slug, now(), now());
  const u = (await one("select id from users where email=?", inv.email))!;
  await run("delete from sessions where user_id=?", u.id);
  await audit(u.id, "account.invite_accepted", `user:${u.id}`, inv.role);
  await startSession(c, u.id);
  return c.redirect(inv.role === "reader" ? "/account" : "/workspace", 303);
});

/* ---------- Google ---------- */
/** Gmail ignores dots, and Google may report an address with other dots than the ones in the settings. */
const mailbox = (e: string) => e.toLowerCase().replace(/^([^@]+)@(gmail|googlemail)\.com$/, (_, n: string) => `${n.replaceAll(".", "")}@gmail.com`);
const callback = `${config.siteUrl}/auth/google/callback`;
const cookie = { httpOnly: true, secure: isHttps, sameSite: "Lax" as const, path: "/auth", maxAge: 600 };
account.get("/auth/google", (c) => {
  if (!config.googleClientId) return c.notFound();
  const state = randomBytes(16).toString("base64url"), verifier = randomBytes(32).toString("base64url");
  setCookie(c, "g_auth", JSON.stringify({ state, verifier, next: safeNext(c.req.query("next")) }), cookie);
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: config.googleClientId, redirect_uri: callback, response_type: "code", scope: "openid email profile", state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", prompt: "select_account" })}`);
});
account.get("/auth/google/callback", async (c) => {
  const fail = (err: string) => page(c, <Login next="/account" err={err} />, 400);
  let k: any; try { k = JSON.parse(getCookie(c, "g_auth") ?? ""); } catch { k = null; }
  deleteCookie(c, "g_auth", { path: "/auth", secure: isHttps });
  if (!k || !c.req.query("code") || c.req.query("state") !== k.state) return fail("Google से लॉग इन पूरा नहीं हुआ। फिर कोशिश करें।");
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: AbortSignal.timeout(15_000), body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, code: c.req.query("code")!, code_verifier: k.verifier, grant_type: "authorization_code", redirect_uri: callback }) }).catch(() => null);
  const tok: any = await res?.json().catch(() => null);
  if (!res?.ok || !tok?.id_token) return fail("Google ने लॉग इन की पुष्टि नहीं की। फिर कोशिश करें।");
  // The token comes straight from Google over TLS, so its claims are checked without a second signature check.
  const g = JSON.parse(Buffer.from(tok.id_token.split(".")[1], "base64url").toString());
  if (g.aud !== config.googleClientId || !/^(https:\/\/)?accounts\.google\.com$/.test(g.iss) || g.exp * 1000 < now() || !g.email_verified) return fail("इस Google खाते का ईमेल पक्का नहीं है।");
  const email = String(g.email).toLowerCase();
  let u = await one("select * from users where google_sub=?", g.sub);
  if (!u) {
    const old = await one("select * from users where email=?", email);
    if (old) {
      // An unverified account may have been made by someone else with this address: drop its password.
      await run("update users set google_sub=?, password_hash=case when email_verified=1 then password_hash else null end, email_verified=1 where id=?", g.sub, old.id);
      u = old;
    } else {
      const r = await run("insert into users(email,google_sub,name,email_verified,created_at) values(?,?,?,1,?)", email, g.sub, String(g.name ?? "").slice(0, 80), now());
      u = await one("select * from users where id=?", r.id);
    }
  }
  if (!u || u.disabled) return fail("यह खाता बंद है।");
  // Google has just confirmed the address, so the owner named in the server's settings needs no invite link.
  if (config.adminEmail && mailbox(email) === mailbox(config.adminEmail) && u.role !== "admin") {
    await run("update users set role='admin', slug=coalesce(slug,?) where id=?", await uniqueUserSlug(u.name || "team"), u.id);
    await audit(u.id, "user.role", u.email, `${u.role} → admin, named in the server settings`);
    u.role = "admin";
  }
  await startSession(c, u.id);
  return c.redirect(u.terms_at ? land(safeNext(k.next), u) : "/account/complete", 303);
});

/* ---------- account ---------- */
account.use("/account/*", async (c, next) => (c.get("user") ? next() : c.redirect("/login")));
account.use("/account", async (c, next) => (c.get("user") ? next() : c.redirect("/login")));
account.get("/account/complete", async (c) => page(c, <Shell title="बस एक कदम और" path="/account" user={c.get("user")}><form className="form" method="post" action="/account/complete"><Profile u={c.get("user")!} terms /><Submit label="पूरा करें" /></form></Shell>));
account.post("/account/complete", async (c) => {
  const u = c.get("user")!, f = await form(c), p = await profileOf(f);
  if (f.get("terms") !== "1" || !p.name || !p.occupation) return c.redirect("/account/complete", 303);
  await run("update users set name=?,country=?,occupation=?,topics=?,terms_at=? where id=?", p.name, p.country, p.occupation, p.topics, now(), u.id);
  if (f.get("newsletter") === "1") await subscribe(u.email, (await settings()).site_name);
  return c.redirect(land("/account", u), 303);
});
account.get("/account", async (c) => {
  const u = c.get("user")!, q = c.req.query("done");
  const sub = await one("select status from subscribers where email=?", u.email);
  const msg = q === "profile" ? "जानकारी सहेज ली गई।" : q === "password" ? "पासवर्ड बदल गया।" : q === "newsletter" ? (sub?.status === "pending" ? "पुष्टि का लिंक ईमेल पर भेजा गया है।" : "न्यूज़लेटर की पसंद बदल गई।") : "";
  const err = q === "badpass" ? "मौजूदा पासवर्ड सही नहीं है, या नया पासवर्ड 10 अक्षर से छोटा या बहुत आसान है।" : q === "lastadmin" ? "आप अकेले एडमिन हैं। पहले किसी और को एडमिन बनाएं।" : "";
  return page(c, <Shell title="मेरा खाता" path="/account" user={u} msg={msg} err={err}>
      <p className="lede">{u.email}</p>
      {atLeast(u, "writer") && <Button size="lg" label="Workspace खोलें" href="/workspace" />}
      <form className="form" method="post" action="/account"><Profile u={u} />{atLeast(u, "writer") && <Area label="परिचय (लेखक पन्ने पर दिखेगा)" name="bio" rows={3} value={u.bio} />}<Submit label="सहेजें" /></form>
      <Heading>न्यूज़लेटर</Heading>
      <form method="post" action="/account/newsletter"><p>{sub?.status === "active" ? "आपको न्यूज़लेटर मिल रहा है।" : sub?.status === "pending" ? "पुष्टि बाकी है। ईमेल में आया लिंक दबाएं।" : "आप न्यूज़लेटर नहीं ले रहे।"}</p><Button type="submit" size="lg" label={sub?.status === "active" ? "न्यूज़लेटर बंद करें" : "न्यूज़लेटर शुरू करें"} /></form>
      <Heading>पासवर्ड</Heading>
      <form className="form" method="post" action="/account/password">
        {u.password_hash && <Field label="मौजूदा पासवर्ड" name="old" type="password" required autoComplete="current-password" />}
        <Field label="नया पासवर्ड" name="new" type="password" required minLength={10} autoComplete="new-password" /><Button type="submit" size="lg" label="पासवर्ड बदलें" />
      </form>
      <Heading>आपका डेटा</Heading>
      <div className="actions"><Button size="lg" label="मेरी जानकारी डाउनलोड करें" href="/account/export" /><form method="post" action="/logout"><Button type="submit" size="lg" label="लॉग आउट" /></form><form method="post" action="/account/logout-all"><Button type="submit" size="lg" label="सभी डिवाइस से लॉग आउट" /></form></div>
      <details><summary>खाता मिटाएं</summary><form className="form" method="post" action="/account/delete" style={{ marginTop: "1rem" }}><p>खाता और सहेजी ख़बरें हमेशा के लिए मिट जाएंगी।</p><Check name="sure" required>हां, मेरा खाता मिटा दें</Check><Submit label="खाता मिटाएं" /></form></details>
    </Shell>,
  );
});
account.post("/account", async (c) => {
  const u = c.get("user")!, f = await form(c), p = await profileOf(f);
  await run("update users set name=?,country=?,occupation=?,topics=?,bio=? where id=?", p.name || u.name, p.country, p.occupation, p.topics, atLeast(u, "writer") ? f.get("bio", 400) : u.bio, u.id);
  return c.redirect("/account?done=profile", 303);
});
account.post("/account/newsletter", async (c) => {
  const u = c.get("user")!, r = await run("update subscribers set status='unsubscribed' where email=? and status='active'", u.email);
  if (!r.changes && !(await limited(`nl:${u.id}`, 5, 3600e3))) await subscribe(u.email, (await settings()).site_name);
  return c.redirect("/account?done=newsletter", 303);
});
account.post("/account/password", async (c) => {
  const u = c.get("user")!, f = await form(c), pw = f.get("new", 300);
  if (passwordProblem(pw, u.email) || (await limited(`pw:${u.id}`, 8, 15 * 60e3)) || (u.password_hash && !(await checkPassword(f.get("old", 300), u.password_hash)))) return c.redirect("/account?done=badpass", 303);
  await run("update users set password_hash=? where id=?", await hashPassword(pw), u.id);
  await run("delete from sessions where user_id=?", u.id);
  await startSession(c, u.id);
  await audit(u.id, "account.password_change"); await mailChanged(u.email);
  return c.redirect("/account?done=password", 303);
});
account.post("/account/logout-all", async (c) => {
  const u = c.get("user")!;
  await endSession(c); await run("delete from sessions where user_id=?", u.id); await audit(u.id, "account.sign_out_everywhere");
  return c.redirect("/login", 303);
});
account.get("/account/export", async (c) => {
  const { password_hash, google_sub, ...u } = c.get("user")!;
  const data = { account: u, bookmarks: await all("select a.title,a.slug,b.created_at from bookmarks b join articles a on a.id=b.article_id where b.user_id=?", u.id), newsletter: await one("select status,created_at from subscribers where email=?", u.email) };
  return c.body(JSON.stringify(data, null, 2), 200, { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="my-data.json"' });
});
account.post("/account/delete", async (c) => {
  const u = c.get("user")!;
  if ((await form(c)).get("sure") !== "1") return c.redirect("/account", 303);
  if (u.role === "admin" && Number((await one("select count(*) n from users where role='admin' and disabled=0"))!.n) < 2) return c.redirect("/account?done=lastadmin", 303);
  await endSession(c);
  await run("delete from subscribers where email=?", u.email);
  await run("delete from bookmarks where user_id=?", u.id);
  await run("update assignments set assignee_id=null where assignee_id=?", u.id);
  await run("delete from sessions where user_id=?", u.id);
  await run("update articles set author_id=null where author_id=?", u.id);
  await run("update articles set reviewer_id=null where reviewer_id=?", u.id);
  await run("delete from users where id=?", u.id);
  await audit(null, "account.deleted", `user:${u.id}`);
  return c.redirect("/", 303);
});
