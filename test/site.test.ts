import "./setup.ts";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { app } from "../src/app.tsx";
import { migrate, one, setSetting } from "../src/db.ts";
import { createArticle } from "../src/lib/content.ts";
import { createInvite, issueCode, type Role } from "../src/lib/auth.ts";

const O = "http://localhost:3000";
const body = `<p>${"यह परीक्षण के लिए लिखा गया वाक्य है। ".repeat(12)}</p>`;
const post = (p: string, data: Record<string, string>, cookie = "", origin = O) => app.request(p, { method: "POST", headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data) });
const json = (m: string, p: string, data: object, cookie: string) => app.request(p, { method: m, headers: { origin: O, cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
const sid = (r: Response) => /sid=[^;]+/.exec(r.headers.get("set-cookie") ?? "")?.[0] ?? "";
const staff = async (role: Role) => { const link = await createInvite(`${role}@example.com`, role, null); return sid(await post(new URL(link).pathname, { name: `Test ${role}`, password: "long-password-1", terms: "1" })); };
let who: Record<string, string> = {}, live = 0;
before(async () => { await migrate(); for (const r of ["writer", "editor", "admin"] as const) who[r] = await staff(r); live = await createArticle({ title: "मानसून की जानकारी", dek: "सार", body, category: "desh", slug: "monsoon", tags: ["मौसम"] }, { status: "published", published_at: Date.now() - 1000 }); });

test("every reader page opens", async () => {
  for (const p of ["/", "/latest", "/trending", "/desh", "/khel", "/series", "/author/desk", "/news/monsoon", "/tag/मौसम", "/search?q=मानसून", "/bookmarks", "/login", "/signup", "/forgot", "/about", "/contact", "/corrections", "/privacy", "/terms", "/rss.xml", "/rss/desh.xml", "/sitemap.xml", "/news-sitemap.xml", "/robots.txt", "/llms.txt"]) assert.equal((await app.request(p)).status, 200, p);
  for (const p of ["/nahin", "/news/x", "/ads.txt", "/series/x", "/author/x", "/latest?page=9"]) assert.equal((await app.request(p)).status, 404, p);
});
test("the key numbers stand just before what happens next, and nothing is lost or shown twice", async () => {
  const show = async (slug: string, end: string) => { await createArticle({ title: slug, dek: "सार", slug, body: body.repeat(8) + end, key_points: ["85 करोड़ ख़र्च"], category: "desh" }, { status: "published", published_at: Date.now() - 9000 }); return (await app.request(`/news/${slug}`)).text(); };
  const h = await show("with-next", "<h2>आगे क्या होगा</h2><p>काम जून में शुरू होगा।</p>"), at = (t: string) => { assert.equal(h.split(t).length, 2, t); return h.indexOf(t); };
  assert.ok(at("मुख्य आँकड़े और तारीख़ें") < at("<h2>आगे क्या होगा</h2>")); assert.ok(h.lastIndexOf("परीक्षण के लिए") < at("मुख्य आँकड़े और तारीख़ें")); at("काम जून में शुरू होगा।");
  const own = await show("own-numbers", "<h2>लीड</h2><h2>पूरी कहानी</h2><h3>लीड में बदलाव</h3><h2>मुख्य आंकड़े और तारीखें</h2><p>अपनी सूची।</p><h2>आगे क्या होगा</h2><p>काम।</p>");
  for (const gone of ["85 करोड़ ख़र्च", "मुख्य आँकड़े", "<h2>लीड</h2>", "पूरी कहानी"]) assert.ok(!own.includes(gone), gone);
  for (const kept of ["अपनी सूची।", "मुख्य आंकड़े और तारीखें", "लीड में बदलाव", "<h2>आगे क्या होगा</h2>"]) assert.ok(own.includes(kept), kept);
  const o = await show("without-next", ""); assert.ok(o.indexOf("मुख्य बातें") < o.indexOf("यह परीक्षण के लिए लिखा गया वाक्य है। यह"));
});
test("search finds variant spellings and ignores odd input", async () => {
  assert.match(await (await app.request("/search?q=मानसू")).text(), /\/news\/monsoon/);
  for (const q of ['"', "* OR", "title:", "-- ;"]) assert.equal((await app.request(`/search?q=${encodeURIComponent(q)}`)).status, 200);
});
test("article markup is valid and hides sources", async () => {
  const h = await (await app.request("/news/monsoon")).text();
  const ld = [...h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const a = ld.find((x) => x["@type"] === "NewsArticle"); assert.equal(a.author["@type"], "Organization"); assert.equal(a.inLanguage, "hi-IN");
  assert.match(h, /href="\/terms"/);
  for (const p of ["/", "/about", "/privacy", "/author/desk", "/llms.txt"]) assert.doesNotMatch(await (await app.request(p)).text(), /\bAI\b|एआई/, p);
  const about = await (await app.request("/about")).text(); assert.match(about, /independent digital news and information platform/); assert.match(about, /href="\/contact"/);
  const terms = await (await app.request("/terms")).text(); assert.match(terms, /User Policy &amp; Terms of Use/); assert.match(terms, /9\. Grievance Redressal/);
  const old = await app.request("/editorial-policy"); assert.equal(old.status, 302); assert.equal(old.headers.get("location"), "/terms");
  assert.match(await (await app.request("/contact?topic=grievance")).text(), /value="grievance" selected|selected="" value="grievance"|value="grievance" selected=""/);
  assert.ok(!h.includes("तथ्यों पर आधारित"));
});
test("ads and ads.txt appear only after a publisher ID is set", async () => {
  assert.ok(!(await (await app.request("/")).text()).includes("adsbygoogle"));
  await post("/admin/ads", { ads_publisher: "ca-pub-1234567890123456", ads_enabled: "1", ads_slot_home: "1234567890" }, who.admin);
  assert.equal(await (await app.request("/ads.txt")).text(), "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n");
  assert.match(await (await app.request("/")).text(), /data-ad-slot="1234567890"/);
  for (const p of ["/login", "/search?q=x", "/contact", "/nahin", "/khel"]) assert.ok(!(await (await app.request(p)).text()).includes("adsbygoogle"), p);
  assert.ok(!(await (await app.request("/", { headers: { cookie: who.editor } })).text()).includes("adsbygoogle"));
  await setSetting("ads_enabled", "0");
});
test("staff pages are closed to others", async () => {
  assert.equal((await app.request("/admin")).status, 302);
  for (const p of ["/admin/analytics", "/admin/users", "/admin/backup/full.json", "/admin/agent"]) { assert.equal((await app.request(p, { headers: { cookie: who.editor } })).status, 403, p); assert.equal((await app.request(p, { headers: { cookie: who.admin } })).status, 200, p); }
  for (const p of ["/admin/analytics?days=90", "/admin/sections", "/admin/ads", "/admin/settings", "/admin/audit", "/admin/email", "/admin/messages", "/admin/newsletter", "/admin/backup", "/admin/backup/articles.csv"]) assert.equal((await app.request(p, { headers: { cookie: who.admin } })).status, 200, p);
  for (const p of ["/workspace", "/workspace/articles?needs=numbers&sort=reads&by=desk", "/workspace/planner", "/workspace/home", "/workspace/tags", "/workspace/media", "/workspace/series"]) assert.equal((await app.request(p, { headers: { cookie: who.editor } })).status, 200, p);
  for (const p of ["/workspace/series", "/workspace/home", "/workspace/tags"]) assert.equal((await app.request(p, { headers: { cookie: who.writer } })).status, 403, p);
  for (const p of ["/workspace", "/workspace/articles", "/workspace/planner"]) assert.equal((await app.request(p, { headers: { cookie: who.writer } })).status, 200, p);
  assert.equal((await post("/workspace/bulk", { do: "publish", id: "1" }, who.writer)).status, 403);
  assert.equal((await app.request("/admin", { headers: { cookie: who.admin } })).headers.get("location"), "/workspace");
  assert.equal((await app.request("/workspace?status=review", { headers: { cookie: who.editor } })).headers.get("location"), "/workspace/articles?status=review");
});
test("forms sent from another site are refused", async () => assert.equal((await post("/logout", {}, who.admin, "https://evil.example")).status, 403));
test("write, review, publish, correct", async () => {
  const id = Number((await post("/workspace/new", {}, who.writer)).headers.get("location")!.split("/").pop());
  const doc = (version: number, x = {}) => ({ version, title: "नई सड़क का काम शुरू", body, category: "desh", slug: "new-road", ...x });
  assert.equal((await (await json("PUT", `/workspace/api/${id}`, doc(1), who.writer)).json() as any).version, 2);
  assert.equal((await json("PUT", `/workspace/api/${id}`, doc(1), who.writer)).status, 409, "stale save");
  assert.equal((await json("POST", `/workspace/api/${id}/publish`, { version: 2 }, who.writer)).status, 403);
  assert.equal((await json("POST", `/workspace/api/${id}/submit`, { version: 2 }, who.writer)).status, 200);
  assert.equal((await json("POST", `/workspace/api/${id}/changes`, { note: "शीर्षक छोटा करें" }, who.editor)).status, 200);
  assert.equal((await one("select status from articles where id=?", id))!.status, "changes");
  assert.equal((await json("POST", `/workspace/api/${id}/submit`, { version: 4 }, who.writer)).status, 200);
  assert.equal((await json("POST", `/workspace/api/${id}/publish`, { version: 2 }, who.editor)).status, 409, "stale publish");
  assert.equal((await json("POST", `/workspace/api/${id}/publish`, { version: 5 }, who.editor)).status, 200);
  assert.equal((await app.request("/news/new-road")).status, 200);
  assert.equal((await json("PUT", `/workspace/api/${id}`, doc(6), who.writer)).status, 403, "writer cannot change a live article");
  assert.equal((await json("PUT", `/workspace/api/${id}`, doc(6), who.editor)).status, 409, "autosave cannot change a live article");
  assert.equal((await json("PUT", `/workspace/api/${id}`, doc(6, { live: true, title: "नई सड़क बननी शुरू" }), who.editor)).status, 200);
  assert.equal((await json("POST", `/workspace/api/${id}/correction`, { note: "तारीख़ ठीक की गई" }, who.editor)).status, 200);
  assert.match(await (await app.request("/corrections")).text(), /तारीख़ ठीक की गई/);
  assert.ok(((await (await app.request(`/workspace/api/${id}/versions`, { headers: { cookie: who.editor } })).json()) as any[]).length >= 3);
});
test("one-time codes work once and run out of attempts", async () => {
  const signup = await post("/signup", { email: "r@example.com", password: "long-password-1", name: "पाठक", country: "भारत", occupation: "छात्र", terms: "1", topics: "khel" });
  assert.equal(signup.status, 200); assert.equal(sid(signup), "");
  const code = await issueCode("r@example.com", "signup"), v = (c: string) => post("/login/verify", { email: "r@example.com", purpose: "signup", code: c });
  assert.equal((await v(code === "000000" ? "000001" : "000000")).status, 401); const ok = await v(code); assert.equal(ok.status, 303); assert.equal((await v(code)).status, 401);
  const page = await (await app.request("/account", { headers: { cookie: sid(ok) } })).text(); assert.match(page, /r@example.com/);
  assert.equal((await post("/login", { email: "r@example.com", password: "wrong-password" })).status, 401);
  const inn = await post("/login", { email: "r@example.com", password: "long-password-1", next: "//evil.example" }); assert.equal(inn.headers.get("location"), "/account");
  const c2 = await issueCode("r@example.com", "login"); for (let i = 0; i < 5; i++) await post("/login/verify", { email: "r@example.com", purpose: "login", code: "x" }); assert.equal((await post("/login/verify", { email: "r@example.com", purpose: "login", code: c2 })).status, 401);
  assert.equal((await json("POST", "/api/bookmarks", { id: live, on: true }, sid(inn))).status, 200); assert.match(await (await app.request("/bookmarks", { headers: { cookie: sid(inn) } })).text(), /monsoon/);
});
test("backup leaves passwords out", async () => {
  const t = await (await app.request("/admin/backup/full.json", { headers: { cookie: who.admin } })).text(), d = JSON.parse(t);
  assert.ok(d.tables.users.length >= 3); assert.ok(!t.includes("password_hash")); assert.ok(d.tables.articles.length);
});
test("the scheduler address needs its secret", async () => {
  assert.equal((await app.request("/cron/tick", { method: "POST" })).status, 403);
  assert.equal((await app.request("/cron/tick", { method: "POST", headers: { authorization: "Bearer s3cret" } })).status, 200);
});
