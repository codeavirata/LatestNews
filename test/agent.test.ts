import "./setup.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { config } from "../src/config.ts";
import { all, migrate, one, run, setSetting } from "../src/db.ts";
import { runAgent } from "../src/agent/run.ts";
import { blockers, publish } from "../src/lib/content.ts";

/* Three pretend outlets and a pretend Gemini. Story text is invented for the test. */
const pub = new Date().toUTCString();
const item = (n: string, t: string, d: string) => `<item><title>${t}</title><link>BASE/${n}</link><description>${d}</description><pubDate>${pub}</pubDate></item>`;
const feeds: Record<string, string> = {
  a: item("a1", "रामगढ़ पुल का उद्घाटन, 40 गांवों को फायदा", "रामगढ़ में नदी पर बने नए पुल का शनिवार को उद्घाटन हुआ। पुल की लागत 85 करोड़ रुपये है और 40 गांव जुड़ेंगे।") + item("a2", "सोने का भाव गिरा, चांदी भी सस्ती", "सर्राफा बाजार में सोने का भाव 300 रुपये गिरा।"),
  b: item("b1", "नदी पर बना रामगढ़ पुल खुला, 85 करोड़ लागत", "शनिवार को रामगढ़ पुल आम लोगों के लिए खुल गया। इससे 40 गांवों का रास्ता आसान होगा।") + item("b2", "टीम इंडिया ने टेस्ट सीरीज जीती", "भारत ने आखिरी टेस्ट मैच जीतकर सीरीज अपने नाम की।"),
  c: item("c1", "रामगढ़: नए पुल से 40 गांव जुड़े, शनिवार को उद्घाटन", "85 करोड़ रुपये से बने पुल का उद्घाटन शनिवार को हुआ।") + item("c2", "टेस्ट सीरीज पर टीम इंडिया का कब्जा, आखिरी मैच जीता", "भारत ने टेस्ट सीरीज जीत ली।"),
};
const seen: any[] = [];
let copy = false, status = 200;
const server = createServer((req, res) => {
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  if (req.url === "/robots.txt") return void res.end("User-agent: *\nDisallow: /closed\n");
  if (req.url!.startsWith("/feed/")) return void res.end(`<rss><channel>${feeds[req.url!.at(-1)!].replaceAll("BASE", base)}</channel></rss>`);
  if (req.url!.startsWith("/closed")) return void res.end("<rss><channel></channel></rss>");
  let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
    const q = JSON.parse(b); seen.push({ url: req.url, user: q.contents[0].parts[0].text }); res.statusCode = status;
    const facts = { same_event: true, disagreements: [], flags: [], facts: [{ fact: "शनिवार को रामगढ़ के नए पुल का लोकार्पण हुआ", reports: [1, 2, 3] }, { fact: "लागत 85 करोड़ रुपये", reports: [1, 2, 3] }, { fact: "40 गांव जुड़ेंगे", reports: [1, 2, 3] }, { fact: "सिर्फ़ एक जगह छपी बात", reports: [1] }] };
    const p = copy ? "रामगढ़ में नदी पर बने नए पुल का शनिवार को उद्घाटन हुआ। पुल की लागत 85 करोड़ रुपये है और 40 गांव जुड़ेंगे।" : "रामगढ़ के लोगों का इंतज़ार ख़त्म हुआ। शनिवार से नया पुल चालू है और आसपास की 40 बस्तियों तक सीधी सड़क पहुंच गई है।";
    const draft = { headline: "रामगढ़ का नया पुल चालू", dek: "चालीस बस्तियों को सीधी सड़क मिली।", slug: "ramgarh-new-bridge-opens", key_points: ["ख़र्च 85 करोड़ रुपये"], sections: [{ heading: "", paragraphs: [p, "इस पर 85 करोड़ रुपये ख़र्च हुए हैं। पहले लोगों को नाव या लंबे चक्कर वाले रास्ते पर निर्भर रहना पड़ता था, अब सफ़र छोटा हो गया है।", "<b>x</b>"] }], seo_title: "रामगढ़ पुल", seo_description: "रामगढ़ पुल चालू", category: "desh", tags: ["रामगढ़"] };
    res.end(JSON.stringify(status === 200 ? { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(req.url!.includes("lite") ? facts : draft) }] } }] } : { error: { message: "quota" } }));
  });
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  config.geminiBase = `${base}/gemini`;
  await migrate(); await run("delete from feeds");
  for (const k of ["a", "b", "c"]) await run("insert into feeds(outlet,url) values(?,?)", `संस्था ${k}`, `${base}/feed/${k}`);
  await run("insert into feeds(outlet,url) values(?,?)", "बंद", `${base}/closed/feed`);
  await setSetting("agent_drafts_per_run", "1"); await setSetting("agent_min_outlets", "3");
});
after(() => { server.close(); server.closeAllConnections(); });

test("reads feeds, groups one event, drafts it for review and publishes nothing", async () => {
  await runAgent("test");
  const g = await all("select count(*) n, count(distinct outlet) o from items where title like '%रामगढ़%' group by cluster_id"); assert.deepEqual(g, [{ n: 3, o: 3 }]);
  assert.equal((await all("select distinct cluster_id from items where title like '%टेस्ट%'")).length, 1);
  assert.equal((await all("select distinct cluster_id from items")).length, 3);
  const a = (await one("select * from articles where origin='ai'"))!;
  assert.equal(a.status, "review"); assert.equal(a.slug, "ramgarh-new-bridge-opens"); assert.ok(!a.body.includes("<b>"));
  assert.equal(JSON.parse(a.checks).tooClose, false); assert.deepEqual(JSON.parse(a.checks).single, ["सिर्फ़ एक जगह छपी बात"]);
  // The writer is given facts only, not the outlets' sentences or single-outlet claims.
  const w = seen.find((s) => !s.url.includes("lite")).user; assert.ok(!w.includes("नदी पर बने नए पुल का शनिवार")); assert.ok(!w.includes("सिर्फ़ एक जगह"));
  assert.match((await one("select last_error from feeds where outlet='बंद'"))!.last_error, /robots/);
});
test("a draft that copies a source cannot be published", async () => {
  const c = (await one("select cluster_id from articles where origin='ai'"))!.cluster_id;
  await run("delete from articles where origin='ai'"); await run("update clusters set status='new',article_id=null where id=?", c);
  copy = true; await runAgent("test"); copy = false;
  const a = (await one("select id,checks from articles where origin='ai'"))!; assert.equal(JSON.parse(a.checks).tooClose, true);
  assert.match((await blockers(a.id)).join(), /too close/); assert.ok((await publish(a.id, null)).length); assert.equal((await one("select status from articles where id=?", a.id))!.status, "review");
});
test("auto-publish works only when switched on and only for allowed sections", async () => {
  const again = async () => { const c = (await one("select cluster_id from articles where origin='ai'"))!.cluster_id; await run("delete from articles where origin='ai'"); await run("update clusters set status='new',article_id=null where id=?", c); await runAgent("test"); return (await one("select status from articles where origin='ai'"))!.status; };
  await setSetting("autopublish", "1"); assert.equal(await again(), "review");
  await setSetting("autopublish_categories", '["desh"]'); assert.equal(await again(), "published");
  await setSetting("autopublish", "0"); assert.equal(await again(), "review");
});
test("the daily limit stops calls to Gemini", async () => {
  await setSetting("agent_daily_calls", "1"); const n = seen.length;
  const c = (await one("select cluster_id from articles where origin='ai'"))!.cluster_id; await run("delete from articles where origin='ai'"); await run("update clusters set status='new',article_id=null where id=?", c);
  await runAgent("test"); assert.equal(seen.length, n); assert.match((await one("select log from agent_runs order by id desc"))!.log, /Daily limit/);
});
