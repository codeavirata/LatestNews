import "./setup.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { before, test } from "node:test";

/* A pretend Gemini that answers with whatever the test sets. */
let answer: object = {}, asked = "";
const gemini = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { asked = b; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(answer) }] } }] })); }); });
await new Promise<void>((r) => gemini.listen(0, r)); gemini.unref();
process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(gemini.address() as { port: number }).port}`;

const { app } = await import("../src/app.tsx");
const { all, migrate, now, one, run, setSetting } = await import("../src/db.ts");
const { createArticle, publish, pinned } = await import("../src/lib/content.ts");
const { createInvite } = await import("../src/lib/auth.ts");
const { cleanHtml, plain } = await import("../src/lib/text.ts");

const O = "http://localhost:3000", text = `<p>${"यह परीक्षण के लिए लिखा गया वाक्य है। ".repeat(12)}</p>`;
const post = (p: string, data: Record<string, string> | [string, string][], cookie = "") => app.request(p, { method: "POST", headers: { origin: O, cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data) });
const json = (m: string, p: string, data: object, cookie: string) => app.request(p, { method: m, headers: { origin: O, cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
const get = async (p: string, cookie = "") => (await app.request(p, { headers: { cookie } })).text();
const said = (r: Response) => new URL(r.headers.get("location")!, O).searchParams;
const article = (title: string, x = {}, extra = {}) => createArticle({ title, body: text, category: "desh", ...x }, { status: "published", published_at: now() - 5000, ...extra });
const who: Record<string, string> = {}, id: Record<string, number> = {};
before(async () => {
  await migrate();
  for (const role of ["writer", "editor", "admin"] as const) {
    const r = await post(new URL(await createInvite(`${role}@example.com`, role, null)).pathname, { name: `Test ${role}`, password: "long-password-1", terms: "1" });
    who[role] = /sid=[^;]+/.exec(r.headers.get("set-cookie") ?? "")![0]; id[role] = (await one("select id from users where role=?", role))!.id;
  }
});

test("editors order the home page, and a new lead replaces only the lead", async () => {
  const a = await article("पहली"), b = await article("दूसरी"), c = await article("तीसरी"), order = (n: number, act: string) => post("/workspace/home/order", { id: String(n), do: act }, who.editor);
  await order(a, "add"); await order(b, "add"); await order(c, "lead"); assert.deepEqual(await pinned(), [c, a, b]);
  await order(b, "up"); assert.deepEqual(await pinned(), [c, b, a]);
  const h = await get("/"); assert.ok(h.indexOf("तीसरी</a>") < h.indexOf("दूसरी</a>") && h.indexOf("दूसरी</a>") < h.indexOf("पहली</a>"));
  const d = await article("चौथी", { featured: true }, { status: "review" }); assert.deepEqual(await pinned(), [c, b, a], "a draft does not push the live lead away");
  await publish(d, id.editor); assert.deepEqual(await pinned(), [d, b, a]);
  // Saving a story from the composer keeps its place.
  const v = (await one("select version,slug from articles where id=?", b))!;
  assert.equal((await json("PUT", `/workspace/api/${b}`, { version: v.version, title: "दूसरी", body: text, category: "desh", live: true, featured: false }, who.editor)).status, 200); assert.deepEqual(await pinned(), [d, b, a]);
  await json("POST", `/workspace/api/${d}/unpublish`, {}, who.editor); assert.deepEqual(await pinned(), [b, a]);
  assert.equal((await order(a, "add")).status, 303); assert.equal((await post("/workspace/home/order", { id: String(a), do: "lead" }, who.writer)).status, 403);
});
test("the breaking line shows, links and goes away", async () => {
  const a = await article("बड़ी ख़बर", { slug: "badi" });
  await post("/workspace/home/breaking", { text: "अभी की <b>ख़बर", article: String(a), hours: "2" }, who.editor);
  assert.match(await get("/latest"), /class="flash".*href="\/news\/badi">अभी की &lt;b&gt;ख़बर/s);
  await setSetting("breaking_until", String(now() - 1)); assert.ok(!(await get("/")).includes('class="flash"'));
});
test("an assignment becomes an article and finishes when it is live", async () => {
  await post("/workspace/planner", { title: "बाज़ार भाव", details: "मंडी के दाम", category: "karobar", who: String(id.writer), due: "2020-01-01" }, who.editor);
  const j = (await one("select * from assignments"))!; assert.equal(j.assignee_id, id.writer); assert.match(await get("/workspace", who.editor), /1 assignment past the due date/); assert.match(await get("/workspace", who.writer), /बाज़ार भाव/);
  const r = await post(`/workspace/planner/${j.id}`, { do: "start" }, who.writer), n = Number(r.headers.get("location")!.split("/").pop());
  const a = (await one("select * from articles where id=?", n))!; assert.equal(a.author_id, id.writer); assert.equal(a.category, "karobar"); assert.equal((await one("select body from notes where article_id=?", n))!.body, "मंडी के दाम");
  // Until someone writes an address, it follows the headline.
  await json("PUT", `/workspace/api/${n}`, { version: a.version, title: "मंडी भाव", body: text, category: "karobar", slug: "" }, who.writer); assert.equal((await one("select slug from articles where id=?", n))!.slug, "mandi-bhav");
  await post(`/workspace/planner/${j.id}`, { do: "delete" }, who.writer); assert.ok(await one("select 1 from assignments where id=?", j.id), "writers cannot remove assignments");
  await run("update articles set body=? where id=?", text, n); await publish(n, id.editor); assert.equal((await one("select done from assignments where id=?", j.id))!.done, 1);
});
test("sections can be added, renamed and deleted only when empty", async () => {
  const add = (slug: string) => post("/admin/sections", { name: "मौसम", slug, blurb: "" }, who.admin);
  for (const s of ["latest", "desh", "news", "Bad-1"]) assert.ok(said(await add(s)).get("err"), s);
  assert.ok(said(await add("mausam")).get("ok")); assert.equal((await app.request("/mausam")).status, 200); assert.match(await get("/"), /href="\/mausam"/);
  await post("/admin/sections/mausam", { name: "मौसम समाचार", do: "save" }, who.admin); assert.match(await get("/latest"), /मौसम समाचार/);
  const a = await article("बारिश", { category: "mausam" }); assert.ok(said(await post("/admin/sections/mausam", { do: "delete" }, who.admin)).get("err"));
  await post("/workspace/bulk", { do: "move", to: "desh", id: String(a) }, who.editor); assert.ok(said(await post("/admin/sections/mausam", { do: "delete" }, who.admin)).get("ok")); assert.equal((await app.request("/mausam")).status, 404);
});
test("tags are joined and stay searchable", async () => {
  const a = await article("क्रिकेट", { tags: ["बीसीसीआई", "BCCI"] });
  await post("/workspace/tags", { tag: "BCCI", to: "बीसीसीआई", do: "rename" }, who.editor); assert.equal((await one("select tags from articles where id=?", a))!.tags, '["बीसीसीआई"]');
  await post("/workspace/tags", { tag: "बीसीसीआई", to: "बोर्ड", do: "rename" }, who.editor); assert.match(await get("/search?q=बोर्ड"), /क्रिकेट/);
});
test("bulk publishing keeps the checks", async () => {
  const good = await article("तैयार", {}, { status: "review" }), short = await createArticle({ title: "छोटी", body: "<p>कम</p>", category: "desh" });
  const r = said(await post("/workspace/bulk", [["do", "publish"], ["back", "//evil.example"], ["id", String(good)], ["id", String(short)]], who.editor));
  assert.equal(r.get("ok"), "1 article published."); assert.match(r.get("err")!, /1 not published.*too short/);
  assert.equal((await one("select status from articles where id=?", short))!.status, "draft");
});
test("notes, presence and copies", async () => {
  const n = await article("मसौदा", { author_id: id.writer }, { status: "draft" }), act = (a: string, d: object, w: string) => json("POST", `/workspace/api/${n}/${a}`, d, who[w]);
  assert.equal((await act("note", { note: "<i>जांच" }, "editor")).status, 200); assert.match(await get(`/workspace/edit/${n}`, who.writer), /&lt;i&gt;जांच/);
  await act("here", {}, "editor"); assert.deepEqual(await (await act("here", {}, "writer")).json(), { others: ["Test editor"] });
  const c = Number(((await (await act("copy", {}, "writer")).json()) as any).go.split("/").pop()), copy = (await one("select * from articles where id=?", c))!; assert.equal(copy.status, "draft"); assert.equal(copy.author_id, id.writer); assert.equal(copy.published_at, null);
  const ai = await article("मशीन", {}, { status: "review", origin: "ai" }); assert.equal((await json("POST", `/workspace/api/${ai}/copy`, {}, who.editor)).status, 409);
  await act("delete", {}, "editor"); assert.equal((await all("select 1 from notes where article_id=?", n)).length, 0);
  assert.equal((await json("POST", `/workspace/api/${ai}/note`, { note: "x" }, who.writer)).status, 403);
});
test("AI suggestions come back clean and change nothing", async () => {
  const n = await article("सुझाव", { author_id: id.writer }, { status: "draft" }), ask = (d: object) => json("POST", `/workspace/api/${n}/assist`, { title: "सुझाव", dek: "", body: text, ...d }, who.writer);
  answer = { seo_title: "<b>शीर्षक</b>", seo_description: "सार", slug: "My New Slug!", tags: ["एक", ""] };
  assert.deepEqual(await (await ask({ kind: "search" })).json(), { seo_title: "शीर्षक", seo_description: "सार", slug: "my-new-slug", tags: ["एक"] }); assert.match(asked, /परीक्षण/);
  assert.equal((await ask({ kind: "search", body: "<p>कम</p>" })).status, 422); assert.equal((await ask({ kind: "constructor" })).status, 400);
  assert.equal((await one("select seo_title from articles where id=?", n))!.seo_title, "");
  await setSetting("agent_daily_calls_facts", "1"); assert.match(((await (await ask({ kind: "headlines" })).json()) as any).error, /Daily limit/);
});
test("suggestions while writing are checked, leave the article alone and stop at half of the day's limit", async () => {
  const n = await article("सुझाव दो", { author_id: id.writer }, { status: "draft" }), body = `<p>मंत्री ने कहा की 5 लाख लोग आए।</p>${text}`;
  const ask = (d: object) => json("POST", `/workspace/api/${n}/assist`, { kind: "all", title: "सुझाव दो", dek: "", section: "desh", body, want: ["dek", "constructor"], ...d }, who.writer);
  const fix = { find: "कहा की 5 लाख", replace: "कहा कि 5 लाख", why: "Spelling" }; await setSetting("agent_daily_calls_facts", "1000");
  answer = { fixes: [fix, { find: "यह लेख में नहीं है", replace: "कुछ", why: "" }, { find: "लोग आए", replace: "7 लोग आए", why: "" }], review: ["<b>Name the source.</b>"], notes: [], title: "सुझाव दो", section: "nowhere", dek: "सार" };
  const r = (await (await ask({})).json()) as any; assert.deepEqual(r.fixes, [fix]); assert.deepEqual(r.review, ["Name the source."]); assert.equal(r.title + r.section + r.slug, ""); assert.equal(r.dek, "सार");
  const sent = JSON.parse(asked).generationConfig.responseSchema.properties; assert.ok(sent.dek && !sent.tags && !sent.seo_title);
  assert.equal((await one("select dek from articles where id=?", n))!.dek, "");
  assert.equal((await ask({ body: "<p>कम</p>" })).status, 422);
  const used = Number((await one("select max(calls) c from ai_usage"))!.c); await setSetting("agent_daily_calls_facts", String(used * 2 - 1));
  const over = await ask({ auto: true }); assert.equal(over.status, 429); assert.match(((await over.json()) as any).error, /half of today's AI limit/);
  assert.equal((await ask({})).status, 200, "a pressed button may use the rest"); await setSetting("agent_daily_calls_facts", String(used)); assert.match(((await (await ask({})).json()) as any).error, /used up for now/);
});
test("only YouTube's player and clean tables pass the filter", () => {
  const good = '<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" title="x"></iframe>'; assert.equal(cleanHtml(good), good);
  for (const src of ["https://evil.example/embed/dQw4w9WgXcQ", "javascript:alert(1)", "https://www.youtube-nocookie.com/embed/../x", "//www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]) assert.equal(cleanHtml(`<iframe src="${src}"></iframe>`), "", src);
  assert.equal(cleanHtml('<table style="x" onclick="y"><tbody><tr><td colspan="2" style="z"><p>क</p></td></tr></tbody></table>'), '<table><tbody><tr><td colspan="2"><p>क</p></td></tr></tbody></table>');
  assert.equal(plain("<table><tr><td>10</td><td>20</td></tr></table>"), "10\n20");
});
test("deleting asks first, keeps live articles unless ticked, and respects who wrote what", async () => {
  const draft = await article("हटाओ <b>", {}, { status: "draft" }), live = await article("लाइव ख़बर"), gone = (n: number) => one("select 1 from articles where id=?", n).then((r) => !r);
  const ask = await post("/workspace/bulk", [["do", "delete"], ["back", "/workspace/articles?status=draft"], ["id", String(draft)], ["id", String(live)]], who.editor), at = ask.headers.get("location")!;
  assert.match(at, /^\/workspace\/delete\?id=/); assert.ok(!(await gone(draft)), "asking deletes nothing");
  const html = await get(at, who.editor); assert.match(html, /Delete 2 articles\?/); assert.match(html, /हटाओ &lt;b&gt;/); assert.match(html, /Also delete the live article/); assert.ok(!(await gone(draft)), "opening the page deletes nothing");
  const both = [["back", "/workspace/articles?status=draft"], ["id", String(draft)], ["id", String(live)]] as [string, string][];
  const r = await post("/workspace/delete", both, who.editor); assert.equal(said(r).get("ok"), "1 article deleted."); assert.match(said(r).get("err")!, /1 article kept/); assert.equal(said(r).get("status"), "draft");
  assert.ok(await gone(draft)); assert.ok(!(await gone(live)));
  assert.equal((await one("select detail from audit where action='article.delete' and target=?", `article:${draft}`))!.detail, "हटाओ <b>");
  const slug = (await one("select slug from articles where id=?", live))!.slug; assert.equal((await app.request(`/news/${slug}`)).status, 200);
  await post("/workspace/delete", [["id", String(live)], ["live", "1"]], who.editor); assert.ok(await gone(live)); assert.equal((await app.request(`/news/${slug}`)).status, 404);
  // Writers reach only their own drafts, and nobody is sent to another site.
  const own = await article("मेरा", { author_id: id.writer }, { status: "draft" }), sent = await article("भेजा", { author_id: id.writer }, { status: "review" }), other = await article("दूसरे का", { author_id: id.editor }, { status: "draft" });
  assert.match(said(await app.request(`/workspace/delete?id=${other}`, { headers: { cookie: who.writer } })).get("err")!, /only delete your own drafts/);
  const w = await post("/workspace/delete", [["back", "//evil.example"], ["live", "1"], ["id", String(own)], ["id", String(sent)], ["id", String(other)]], who.writer);
  assert.match(w.headers.get("location")!, /^\/workspace\/articles\?/); assert.ok(await gone(own)); assert.ok(!(await gone(sent)) && !(await gone(other)));
  assert.equal((await post("/workspace/delete", { id: String(sent), live: "1" })).status, 401, "signed out"); assert.ok(!(await gone(sent)));
});
test("only an admin can publish wording that is too close to a source, after reading the passages", async () => {
  const { publishDue, blockers } = await import("../src/lib/content.ts"), { decide } = await import("../src/agent/auto.ts");
  const copied = "नदी पर बने नए पुल का शनिवार को मुख्यमंत्री ने बड़ी भीड़ के सामने उद्घाटन किया", own = (n: number) => `<p>${"यह हमारा अपना लिखा वाक्य है जो कहीं और नहीं छपा। ".repeat(n)}</p>`;
  const { id: feed } = await run("insert into feeds(outlet,url) values('दूसरी संस्था','https://f/anyway')"), { id: cl } = await run("insert into clusters(title,created_at,updated_at) values('पुल',?,?)", now(), now());
  await run("insert into items(feed_id,outlet,url,title,body,published_at,fetched_at,cluster_id) values(?,'दूसरी संस्था','https://x/anyway','पुल',?,?,?,?)", feed, `${copied}।`, now(), now(), cl);
  const n = await article("पुल चालू", { body: `<p>${copied}।</p>${own(8)}` }, { status: "review", origin: "ai", cluster_id: cl, published_at: null }), row = async () => (await one("select * from articles where id=?", n))!;
  const go = async (d: object, w: string) => json("POST", `/workspace/api/${n}/publish`, { version: (await row()).version, ...d }, who[w]), page = await get(`/workspace/edit/${n}`, who.admin), v = (await row()).version;
  assert.match(page, /id="publish-anyway"/); assert.ok(page.includes("दूसरी संस्था")); assert.ok(!(await get(`/workspace/edit/${n}`, who.editor)).includes('id="publish-anyway"'));
  assert.equal((await go({}, "admin")).status, 422); assert.equal((await go({ anyway: true, seen: v }, "editor")).status, 403); assert.equal((await go({ anyway: true, seen: v - 1 }, "admin")).status, 409); assert.equal((await go({ anyway: true }, "admin")).status, 409);
  // Nothing automatic gets past the check.
  await setSetting("autopublish", "1"); assert.match(await decide(n), /too close/); await setSetting("autopublish", "0");
  await run("update articles set status='scheduled',publish_at=? where id=?", now() - 1, n); await publishDue(); assert.notEqual((await row()).status, "published"); await run("update articles set status='review',publish_at=null where id=?", n);
  // The other checks still count.
  const title = (await row()).title; await run("update articles set title='' where id=?", n); assert.equal((await go({ anyway: true, seen: (await row()).version }, "admin")).status, 422); await run("update articles set title=? where id=?", title, n);
  assert.equal((await go({ anyway: true, seen: (await row()).version }, "admin")).status, 200); assert.equal((await row()).status, "published");
  const log = (await one("select * from audit where action='article.publish_anyway'"))!; assert.equal(log.user_id, id.admin); assert.equal(log.target, `article:${n}`); assert.match(log.detail, /दूसरी संस्था: \d+ words in a row/);
  assert.match(await get(`/workspace/edit/${n}`, who.admin), /Test admin published it anyway/);
  // A live edit may not bring it closer to the source.
  const live = async (body: string) => json("PUT", `/workspace/api/${n}`, { version: (await row()).version, title, body, category: "desh", live: true }, who.editor);
  assert.equal((await live(`<p>${copied}।</p>${own(9)}`)).status, 200); await run("update items set body=? where url='https://x/anyway'", `${copied}। उन्होंने गांव के लोगों से लंबी बातचीत भी की और आगे की योजना बताई।`);
  assert.equal((await live(`<p>${copied}। उन्होंने गांव के लोगों से लंबी बातचीत भी की और आगे की योजना बताई।</p>${own(9)}`)).status, 422);
  // Taken down, it is blocked again like any other.
  await json("POST", `/workspace/api/${n}/unpublish`, {}, who.editor); assert.match((await blockers(n)).join(), /too close/);
});
