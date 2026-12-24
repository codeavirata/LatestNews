import "./setup.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { config } from "../src/config.ts";
import { all, DEFAULTS, migrate, now, one, run, setSetting, settings } from "../src/db.ts";
import { act, decideAgain, nextSlot, publishQueued, reasonsToHold, takeDown } from "../src/agent/auto.ts";
import { extractRelease } from "../src/agent/feeds.ts";
import { searchCommons } from "../src/agent/photos.ts";
import { rewordArticle } from "../src/agent/reword.ts";
import { agentNow, agentRunning, closeLostRuns, later, redraft, runAgent, startAgent, stopAgent } from "../src/agent/run.ts";
import { withoutShared } from "../src/lib/text.ts";
import { mergeStories } from "../src/agent/cluster.ts";
import { tick } from "../src/scheduler.ts";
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
let reword: ((t: string) => string) | null = null, groups: string[] = [], copy = false, status = 200, doubt = false, flags: string[] = [];
/** A PNG header is all the site reads to learn a picture's size. */
const png = (w: number, h: number) => { const b = Buffer.alloc(64); Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const release = `<html><img src="/WriteReadData/specificdocs/photo/banner.png"><h2>पोलावरम बांध को मंज़ूरी</h2><div>प्रविष्टि तिथि: ${new Date(Date.now() + 4.5 * 3600e3).toUTCString().replace(/^\w+, (\d+) (\w+) (\d+) (\d+):(\d+).*/, (_m, d, m, y, h, min) => `${+d} ${m.toUpperCase()} ${y} ${h % 12 || 12}:${min}${h < 12 ? "AM" : "PM"}`)} by PIB Delhi</div>
 <p>जल मंत्रालय ने पोलावरम बांध के अगले चरण को मंज़ूरी दी है और इस पर 900 करोड़ रुपये ख़र्च होंगे।</p><p><img src="/WriteReadData/userfiles/image/small.png"><img alt="बांध का दृश्य" src="/WriteReadData/userfiles/image/dam.png"></p><p>काम 18 महीने में पूरा होगा।</p><p>***</p><p>PU</p><span>(रिलीज़ आईडी: 1)</span><img src="/WriteReadData/userfiles/image/after.png"></html>`;
const server = createServer((req, res) => {
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  if (req.url === "/robots.txt") return void res.end("User-agent: *\nDisallow: /closed\n");
  if (req.url!.startsWith("/feed/")) return void res.end(`<rss><channel>${feeds[req.url!.at(-1)!].replaceAll("BASE", base)}</channel></rss>`);
  if (req.url === "/greeting") return void res.end("<p>बधाई</p>");
  if (req.url === "/release") return void res.end(release);
  if (req.url!.endsWith("small.png")) return void res.end(png(80, 80));
  if (req.url!.endsWith(".png")) return void res.end(png(1200, 700));
  if (req.url!.startsWith("/closed")) return void res.end("<rss><channel></channel></rss>");
  let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
    const q = JSON.parse(b); seen.push({ url: req.url, system: q.systemInstruction.parts[0].text, user: q.contents[0].parts[0].text }); res.statusCode = status;
    const asks = (t: string) => q.systemInstruction.parts[0].text.includes(t), answer = (o: object) => res.end(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(o) }] } }] }));
    if (status === 200 && asks("fact checker")) return void answer({ unsupported: doubt ? [{ statement: "ग़लत बात", problem: "No report says so." }] : [] });
    if (status === 200 && reword && asks("You are a copy editor")) return void answer({ names: ["रामगढ़"], texts: q.contents[0].parts[0].text.split("\n\n").map((t: string, i: number) => ({ number: i + 1, text: reword!(t.split("\n")[0].replace(/^\d+\. /, "")) })) });
    if (status === 200 && asks("You group headlines")) return void answer({ groups: [q.contents[0].parts[0].text.split("\n").flatMap((t: string, i: number) => (groups.some((g) => t.includes(g)) ? [i + 1] : []))] });
    if (status === 200 && asks("photo editor")) return void answer({ best: 1, alt: "नदी पर बना नया पुल" });
    if (status === 200 && asks("You choose stories")) return void answer({ scores: q.contents[0].parts[0].text.split("\n").map((t: string, i: number) => ({ number: i + 1, score: /बधाई/.test(t) ? 1 : 7 })) });
    const all3 = q.contents[0].parts[0].text.match(/<report number/g)?.map((_: string, i: number) => i + 1) ?? [];
    const facts = { other_event: [], disagreements: [], flags, facts: [{ fact: "शनिवार को रामगढ़ के नए पुल का लोकार्पण हुआ", reports: all3 }, { fact: "लागत 85 करोड़ रुपये", reports: all3 }, { fact: "40 गांव जुड़ेंगे", reports: all3 }, { fact: "सिर्फ़ एक जगह छपी बात", reports: [all3.length] }] };
    const p = copy ? "रामगढ़ में नदी पर बने नए पुल का शनिवार को उद्घाटन हुआ। पुल की लागत 85 करोड़ रुपये है और 40 गांव जुड़ेंगे।" : "रामगढ़ के लोगों का इंतज़ार ख़त्म हुआ। शनिवार से नया पुल चालू है और आसपास की 40 बस्तियों तक सीधी सड़क पहुंच गई है।";
    const draft = { headline: "रामगढ़ का नया पुल चालू", headline_angle: "नाव का सफ़र ख़त्म, पुल से जुड़ीं 40 बस्तियां", dek: "चालीस बस्तियों को सीधी सड़क मिली।", slug: "ramgarh-new-bridge-opens", key_points: ["ख़र्च 85 करोड़ रुपये"], sections: [{ heading: "", paragraphs: [p, "इस पर 85 करोड़ रुपये ख़र्च हुए हैं। पहले लोगों को नाव या लंबे चक्कर वाले रास्ते पर निर्भर रहना पड़ता था, अब सफ़र छोटा हो गया है।", "<b>x</b>"] }], seo_title: "रामगढ़ पुल", seo_description: "रामगढ़ पुल चालू", category: "desh", tags: ["रामगढ़"] };
    res.end(JSON.stringify(status === 200 ? { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(asks("researcher") ? facts : draft) }] } }] } : { error: { message: "quota" } }));
  });
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  config.geminiBase = `${base}/gemini`;
  await migrate(); await run("delete from feeds");
  for (const k of ["a", "b", "c"]) await run("insert into feeds(outlet,url) values(?,?)", `संस्था ${k}`, `${base}/feed/${k}`);
  await run("insert into feeds(outlet,url) values(?,?)", "बंद", `${base}/closed/feed`);
  await setSetting("agent_drafts_per_run", "1"); await setSetting("agent_min_outlets", "3"); await setSetting("agent_daily_calls", "500"); await setSetting("agent_daily_calls_facts", "500"); await setSetting("agent_min_words", "10"); await setSetting("photo_commons", "0"); await setSetting("photo_subject", "0");
  for (const [k, v] of Object.entries({ autopublish_source: "any", autopublish_delay_min: "0", autopublish_gap_min: "0", autopublish_from: "0", autopublish_to: "0", autopublish_min_words: "10", autopublish_hold_single: "0" })) await setSetting(k, v);
});
after(() => { server.close(); server.closeAllConnections(); });

test("reads feeds, groups one event, drafts it for review and publishes nothing", async () => {
  await runAgent("test");
  const g = await all("select count(*) n, count(distinct outlet) o from items where title like '%रामगढ़%' group by cluster_id"); assert.deepEqual(g, [{ n: 3, o: 3 }]);
  assert.equal((await all("select distinct cluster_id from items where title like '%टेस्ट%'")).length, 1);
  assert.equal((await all("select distinct cluster_id from items")).length, 3);
  const a = (await one("select * from articles where origin='ai'"))!;
  assert.equal(a.status, "review"); assert.equal(a.slug, "ramgarh-new-bridge-opens"); assert.ok(!a.body.includes("<b>"));
  assert.deepEqual(JSON.parse(a.checks).headlines, ["रामगढ़ का नया पुल चालू", "नाव का सफ़र ख़त्म, पुल से जुड़ीं 40 बस्तियां", "रामगढ़ पुल"]);
  assert.equal(JSON.parse(a.checks).tooClose, false); assert.deepEqual(JSON.parse(a.checks).single, ["सिर्फ़ एक जगह छपी बात"]);
  // The writer is given facts only, never the outlets' sentences, and is told which facts rest on one outlet.
  const w = seen.find((s) => !s.url.includes("lite")).user; assert.ok(!w.includes("नदी पर बने नए पुल का शनिवार")); assert.match(w, /सिर्फ़ एक जगह छपी बात \[one outlet only\]/);
  // The writer works from the owner's prompts, with the length an admin set.
  const rules = seen.find((s) => !s.url.includes("lite")).system; assert.match(rules, /at most 12 words/); assert.match(rules, /Write 500 to 750 words/); assert.match(rules, /आपके लिए इसका क्या मतलब है/); assert.match(rules, /never state one of them as settled/);
  assert.match((await one("select last_error from feeds where outlet='बंद'"))!.last_error, /robots/);
});
test("a draft that copies a source cannot be published", async () => {
  const c = (await one("select cluster_id from articles where origin='ai'"))!.cluster_id;
  await run("delete from articles where origin='ai'"); await run("update clusters set status='new',article_id=null where id=?", c);
  copy = true; await runAgent("test"); copy = false;
  const a = (await one("select id,checks from articles where origin='ai'"))!; assert.equal(JSON.parse(a.checks).tooClose, true);
  assert.match((await blockers(a.id)).join(), /too close/); assert.ok((await publish(a.id, null)).length); assert.equal((await one("select status from articles where id=?", a.id))!.status, "review");
});
test("wording too close to a source is reworded, unless the new version changes a figure", async () => {
  const a = (await one("select * from articles where origin='ai'"))!, own = "अब 40 बस्तियों का रास्ता छोटा हुआ, क्योंकि रामगढ़ वाला पुल शनिवार से चल पड़ा। इस काम में 85 करोड़ रुपये लगे।";
  const checks = async () => JSON.parse((await one("select checks from articles where id=?", a.id))!.checks);
  assert.equal((await checks()).tooClose, true);
  reword = () => own.replace("85", "95"); assert.match(await rewordArticle(a.id, 1), /still too close/); assert.equal((await one("select body from articles where id=?", a.id))!.body, a.body);
  reword = () => own; assert.equal(await rewordArticle(a.id, 1), ""); const b = (await one("select body,version from articles where id=?", a.id))!; assert.ok(b.body.includes(own)); assert.equal(b.version, a.version + 1);
  assert.equal((await checks()).tooClose, false); assert.deepEqual(await blockers(a.id), []); assert.ok((await checks()).names.includes("रामगढ़"));
  // Passages that stay close go to the writing model after two rounds, with the reason the last version was refused.
  await run("update articles set body=? where id=?", a.body, a.id); let tries = 0; seen.length = 0;
  reword = (t) => (tries++ < 2 * JSON.parse((a.checks as string)).passages.length + 2 && seen.filter((q) => !q.url.includes("lite")).length === 0 ? t : own); assert.equal(await rewordArticle(a.id, 1), "");
  const strong = seen.find((q) => !q.url.includes("lite")); assert.match(strong.user, /was refused: it still has the marked runs/); assert.ok((strong.user.match(/Marked run/g) ?? []).length >= 1);
  // The same happens by itself while a draft is written.
  await run("delete from articles where id=?", a.id); await run("update clusters set status='new',article_id=null where id=?", a.cluster_id);
  copy = true; await runAgent("test"); copy = false; reword = null;
  const c = (await one("select body,checks from articles where origin='ai'"))!; assert.ok(c.body.includes(own)); assert.equal(JSON.parse(c.checks).tooClose, false);
});
test("auto-publish works only when switched on and only for allowed sections", async () => {
  const again = async () => { const c = (await one("select cluster_id from articles where origin='ai'"))!.cluster_id; await run("delete from articles where origin='ai'"); await run("update clusters set status='new',article_id=null where id=?", c); await runAgent("test"); return (await one("select status from articles where origin='ai'"))!.status; };
  await setSetting("autopublish", "1"); assert.equal(await again(), "review");
  await setSetting("autopublish_categories", '["desh"]'); assert.equal(await again(), "published");
  await setSetting("autopublish", "0"); assert.equal(await again(), "review");
});
const base = () => `http://localhost:${(server.address() as AddressInfo).port}`;
/** A fresh draft of the bridge story, judged by auto-publish as it is set now. */
const redo = async () => { const c = (await one("select cluster_id from articles where origin='ai' and title like '%पुल%'"))!.cluster_id; await run("delete from articles where cluster_id=?", c); await run("update clusters set status='new',article_id=null where id=?", c); await runAgent("test"); const a = (await one("select id,status,publish_at from articles where cluster_id=?", c))!; return { ...a, why: JSON.parse((await one("select reasons from auto_decisions where article_id=?", a.id))?.reasons ?? "[]").join("; ") } as { id: number; status: string; publish_at: number | null; why: string }; };

test("auto-publish holds a draft for every reason it is given", async () => {
  await setSetting("autopublish", "1");
  const hold = async (k: string, v: string, why: RegExp) => { const was = (await settings())[k]; await setSetting(k, v); const a = await redo(); assert.equal(a.status, "review", k); assert.match(a.why, why); await setSetting(k, was); };
  await hold("autopublish_source", "official", /No government source/);
  await hold("autopublish_min_words", "900", /Too short/);
  await hold("autopublish_photo", "1", /No photo/);
  await hold("autopublish_hold_single", "1", /only one outlet/);
  await hold("autopublish_block_words", "क्रिकेट, रामगढ़", /blocked word: रामगढ़/);
  await hold("autopublish_paused_until", String(now() + 1e6), /paused/);
  doubt = true; assert.match((await redo()).why, /fact check found 1 problem/); doubt = false;
  flags = ["court"]; assert.match((await redo()).why, /court/); await setSetting("autopublish_hold", "[]"); assert.equal((await redo()).status, "published");
  flags = ["minor"]; assert.match((await redo()).why, /minor/); flags = []; await setSetting("autopublish_hold", DEFAULTS.autopublish_hold);
});
test("a trial run publishes nothing", async () => {
  await setSetting("autopublish_mode", "trial"); const a = await redo(); assert.equal(a.status, "review"); assert.equal((await one("select state from auto_decisions where article_id=?", a.id))!.state, "trial");
  await setSetting("autopublish_mode", "live"); assert.deepEqual(await decideAgain(), { seen: 1, passed: 1 }); assert.equal((await one("select status from articles where id=?", a.id))!.status, "published");
});
test("queued stories wait, can be stopped, and go back to review when auto-publish is switched off", async () => {
  await setSetting("autopublish_delay_min", "30");
  const a = await redo(); assert.equal(a.status, "scheduled"); assert.ok(a.publish_at! > now() + 29 * 60e3);
  const status = async () => (await one("select status from articles where id=?", a.id))!.status, due = async () => { const t = now() - 1; await run("update articles set publish_at=? where id=?", t, a.id); await run("update auto_decisions set publish_at=? where article_id=?", t, a.id); };
  assert.deepEqual(await act(a.id, "stop", 1), []); assert.equal(await status(), "review"); assert.equal((await decideAgain()).seen, 0);
  await act(a.id, "allow", 1); assert.equal(await status(), "scheduled");
  await due(); await setSetting("autopublish_paused_until", String(now() + 1e6)); await tick(); assert.equal(await status(), "scheduled");
  await setSetting("autopublish_paused_until", "0"); await setSetting("autopublish", "0"); await tick(); assert.equal(await status(), "review");
  await setSetting("autopublish", "1"); await decideAgain(); await due(); assert.equal(await publishQueued(), 1); assert.equal(await status(), "published");
  assert.equal(await takeDown(1, 1), 1); assert.equal(await status(), "archived"); await setSetting("autopublish_delay_min", "0");
});
test("publishing hours and gaps follow Indian time", () => {
  const s = { autopublish_delay_min: "0", autopublish_gap_min: "30", autopublish_from: "6", autopublish_to: "23" }, ist = (t: string) => Date.parse(`2026-12-24T${t}+05:30`);
  assert.equal(nextSlot(s, 0, ist("10:00")), ist("10:00")); assert.equal(nextSlot(s, ist("09:50"), ist("10:00")), ist("10:20"));
  assert.equal(nextSlot(s, 0, ist("03:00")), ist("06:00")); assert.equal(nextSlot(s, 0, ist("23:30")), Date.parse("2026-12-25T06:00+05:30"));
  const night = { ...s, autopublish_from: "20", autopublish_to: "4" }; assert.equal(nextSlot(night, 0, ist("02:00")), ist("02:00")); assert.equal(nextSlot(night, 0, ist("12:00")), ist("20:00"));
});
test("a government release is read whole and makes a story with its photo", async () => {
  feeds.d = item("release", "पोलावरम बांध के अगले चरण को मंज़ूरी", "").replace(/<pubDate>.*<\/pubDate>/, "") + item("greeting", "मंत्री ने बधाई दी", "").replace(/<pubDate>.*<\/pubDate>/, "");
  await run("insert into feeds(outlet,url,official) values('पीआईबी',?,1)", `${base()}/feed/d`); seen.length = 0;
  await runAgent("test");
  const a = (await one("select a.*,m.credit,m.source,m.width from articles a join media m on m.id=a.cover_id order by a.id desc"))!; assert.ok(a, (await one("select log from agent_runs order by id desc"))!.log);
  assert.deepEqual([a.credit, a.source, a.width], ["फ़ोटो: पीआईबी", `${base()}/release`, 1200]);
  const w = seen.find((s) => s.user.startsWith("<release>")).user; assert.match(w, /900 करोड़/); assert.ok(!/PU|by PIB/.test(w));
  assert.equal(JSON.parse(a.checks).official, true); assert.equal((await one("select status from clusters where title like '%बधाई%'"))!.status, "new");
  await run("update feeds set enabled=0 where official=1");
});
test("a release is cut out of its page", () => {
  const r = extractRelease(release, "https://www.pib.gov.in/x"); assert.deepEqual(r.images.map((i) => i.url.split("/").at(-1)), ["small.png", "dam.png"]); assert.ok(r.published); assert.match(r.text, /^जल मंत्रालय[\s\S]*पूरा होगा।$/);
  assert.equal(extractRelease(release.replace(/प्रविष्टि तिथि: .*?M by/, "Posted On: 24 DEC 2026 4:46PM by"), "https://x.in/").published, Date.parse("2026-12-24T16:46+05:30"));
});
test("only openly licensed photos are taken from Wikimedia Commons", async () => {
  const real = globalThis.fetch, file = (n: number, license: string, width = 2000) => ({ index: n, title: `File:Dam ${n}.jpg`, imageinfo: [{ url: `https://u/${n}.jpg`, thumburl: `https://u/${n}-1280.jpg`, descriptionurl: `https://c/${n}`, mime: "image/jpeg", width, height: width / 1.5, extmetadata: { LicenseShortName: { value: license }, Artist: { value: "<a>Ministry of Jal Shakti</a>" } } }] });
  globalThis.fetch = (async () => new Response(JSON.stringify({ query: { pages: { a: file(2, "GODL-India"), b: file(1, "CC BY-NC-SA 4.0"), c: file(3, "GODL-India", 300) } } }))) as typeof fetch;
  try { const r = await searchCommons(["Polavaram Dam"]); assert.equal(r.length, 1); assert.deepEqual([r[0].url, r[0].source, r[0].credit], ["https://u/2-1280.jpg", "https://c/2", "फ़ाइल फ़ोटो: Ministry of Jal Shakti, GODL-India, Wikimedia Commons"]); } finally { globalThis.fetch = real; }
});
test("words an outlet took from a release are not the outlet's own", () => {
  assert.equal(withoutShared("एक दो तीन चार पांच छह सात", ["शून्य दो तीन चार पांच छह"]), "एक zzshared zzshared zzshared zzshared zzshared सात");
});
test("a story too thin for a full article is left, and a draft can be written again", async () => {
  await setSetting("autopublish", "0"); const a = await redo(); assert.equal(a.status, "review");
  await setSetting("agent_min_words", "400"); assert.match((await redraft(a.id, 1)).reason!, /too few for a full story/); await setSetting("agent_min_words", "100"); assert.match((await redraft(a.id, 1)).reason!, /could write only \d+ words/);
  assert.equal((await one("select article_id from clusters where article_id=?", a.id))!.article_id, a.id); assert.equal((await one("select status from articles where id=?", a.id))!.status, "review");
  await setSetting("agent_min_words", "10"); const b = await redraft(a.id, 1); assert.ok(b.id && b.id !== a.id); assert.equal((await one("select status from articles where id=?", a.id))!.status, "archived"); assert.ok((await redraft(a.id, 1)).reason);
  await run("delete from articles where id=?", a.id); assert.match(seen.find((s) => !s.url.includes("lite")).user, /85/);
});
test("one event told in different words ends up under one headline", async () => {
  const add = async (t: string, extra = "") => { const { id } = await run(`insert into clusters(title,created_at,updated_at${extra && ",split"}) values(?,?,?${extra && ",1"})`, t, now(), now()); await run("insert into items(feed_id,outlet,url,title,published_at,fetched_at,cluster_id) values((select min(id) from feeds),?,?,?,?,?,?)", t.slice(0, 4), `https://x/${id}`, t, now(), now(), id); return id; };
  const a = await add("तूफ़ान से तट पर तबाही"), b = await add("चक्रवात ने मचाया कहर"), c = await add("चक्रवात पर अलग ख़बर", "split"), d = await add("बजट सत्र शुरू"); groups = ["तूफ़ान", "चक्रवात"];
  assert.equal(await mergeStories("lite", 500, 864e5), 1); groups = [];
  const left = (await all(`select id,outlets from clusters where id in (${[a, b, c, d].join()})`)); assert.equal(left.length, 3); assert.equal(left.find((x) => x.id === a || x.id === b)!.outlets, 2);
  assert.equal((await one("select count(*) n from items where cluster_id in (?,?)", a, b))!.n, 2);
});
test("collected reports are deleted after 20 hours, articles stay, and old links do not come back", async () => {
  const art = (await one("select id,cluster_id,checks from articles where origin='ai' and title like '%पुल%'"))!, links = (await all("select url from items where cluster_id=?", art.cluster_id)).length;
  await tick(); assert.ok((await one("select count(*) n from items where body<>'' or summary<>''"))!.n > 3);
  // The source's own time counts, even for a report collected just now. Undated skips have none.
  await run("update items set published_at=? where published_at>0", now() - 19 * 3600e3); await tick(); assert.ok((await one("select count(*) n from items where body<>'' or summary<>''"))!.n > 3);
  await run("update items set published_at=? where published_at>0", now() - 21 * 3600e3); await run("update items set fetched_at=? where published_at=0", now() - 21 * 3600e3); await tick();
  assert.equal((await one("select count(*) n from items where body<>'' or summary<>'' or images<>'[]'"))!.n, 0);
  assert.equal((await one("select count(*) n from items where cluster_id not in (select id from clusters where article_id is not null)"))!.n, 0); assert.equal((await one("select count(*) n from clusters where article_id is null"))!.n, 0);
  assert.equal((await all("select url from items where cluster_id=? and title<>''", art.cluster_id)).length, links); assert.ok(await one("select 1 from articles where id=?", art.id));
  // The last full copy check still counts, until the marked passage is rewritten.
  const passage = "नदी पर बने नए पुल का शनिवार को उद्घाटन हुआ", old = (await one("select body from articles where id=?", art.id))!.body;
  await run("update articles set checks=?,body=? where id=?", JSON.stringify({ tooClose: true, similarity: { overlapPct: 20, longestRun: 10, passage, outlet: "x" } }), `${old}<p>${passage}</p>`, art.id); assert.match((await blockers(art.id)).join(), /too close/);
  await run("update articles set body=? where id=?", old, art.id); assert.ok(!(await blockers(art.id)).join().includes("too close")); await run("update articles set checks=? where id=?", art.checks, art.id);
  const n = (await one("select count(*) n from items"))!.n; await runAgent("test"); assert.equal((await one("select count(*) n from items"))!.n, n);
});
test("the daily limit stops calls to Gemini", async () => {
  await setSetting("agent_daily_calls", "1"); await setSetting("agent_daily_calls_facts", "1"); await setSetting("autopublish", "0"); const n = seen.length;
  const c = (await one("select cluster_id from articles where origin='ai' and title like '%पुल%' order by (select count(*) from items i where i.cluster_id=articles.cluster_id) desc"))!.cluster_id; await run("delete from articles where cluster_id=?", c); await run("update clusters set status='new',article_id=null where id=?", c); await run("update items set published_at=? where cluster_id=?", now(), c);
  await runAgent("test"); assert.equal(seen.length, n); assert.match((await one("select log from agent_runs order by id desc"))!.log, /Daily limit/);
});
test("a run can be stopped, shows what it does, and one that died does not block the next", async () => {
  await setSetting("agent_daily_calls", "500"); await setSetting("agent_daily_calls_facts", "500");
  assert.equal(await stopAgent(), false);
  assert.equal(await startAgent("test"), true); assert.equal(await startAgent("test"), false); assert.match(agentNow()!.doing, /Collecting/);
  const id = agentNow()!.id; assert.equal(await stopAgent(), true); assert.equal(agentRunning(), false);
  await new Promise((r) => setTimeout(r, 300));
  const stopped = (await one("select * from agent_runs where id=?", id))!; assert.ok(stopped.finished_at); assert.match(stopped.log, /Stopped by an editor/); assert.equal(stopped.drafted, 0);
  // A step that never comes back counts as dead after 16 minutes.
  assert.equal(await startAgent("test"), true); const dead = agentNow()!, real = Date.now;
  Date.now = () => real() + 17 * 60e3; try { assert.equal(agentRunning(), false); await closeLostRuns(); assert.match((await one("select log from agent_runs where id=?", dead.id))!.log, /Cut off/); } finally { Date.now = real; }
  await new Promise((r) => setTimeout(r, 500));
});
test("a story asked for twice is written once", async () => {
  let n = 0; const job = async () => { n++; await new Promise((r) => setTimeout(r, 20)); return { id: 1 }; };
  assert.equal(later("story:1", job, async () => {}), true); assert.equal(later("story:1", job, async () => {}), false); assert.equal(later("story:2", job, async () => {}), true);
  await new Promise((r) => setTimeout(r, 60)); assert.equal(n, 2); assert.equal(later("story:1", job, async () => {}), true); await new Promise((r) => setTimeout(r, 40));
});
test("the owner's three added rules reach the writer, also in a brief that an admin changed", async () => {
  const { EDITOR_BRIEF, withAdded } = await import("../src/agent/brief.ts"), before = EDITOR_BRIEF.replace(/\n6\. Introduce[\s\S]*?\n9\. Keep/, "\n6. Keep").replace("\n10. Mobile", "\n7. Mobile");
  assert.ok(!before.includes("Pokhran")); assert.equal(withAdded(before), EDITOR_BRIEF); assert.equal(withAdded(EDITOR_BRIEF), EDITOR_BRIEF);
  assert.match(withAdded("My own brief."), /^My own brief\.\n\n6\. Introduce Before Referencing[\s\S]*Key Numbers section\.$/);
  await setSetting("agent_brief", `${before}\nMy own line.`); await setSetting("owner_brief", "2"); await migrate();
  assert.equal((await one("select value from settings where key='agent_brief'"))!.value, `${EDITOR_BRIEF}\nMy own line.`);
  await setSetting("agent_brief", EDITOR_BRIEF); await migrate(); assert.equal((await one("select value from settings where key='agent_brief'"))!.value, EDITOR_BRIEF);
});
test("a draft with a missing part or a name in English letters is sent back", async () => {
  const { faults } = await import("../src/agent/write.ts");
  const good = { headline: "शाह ने योजना शुरू की", dek: "सार", slug: "x", key_points: ["1 योजना", "2 करोड़", "3 राज्य"], sections: [{ heading: "", paragraphs: ["गृह मंत्री अमित शाह ने GST portal और Google के साथ API शुरू किया। नारी शक्ति योजना भी चलेगी।"] }], seo_title: "", seo_description: "", category: "desh", tags: [] };
  assert.deepEqual(faults(good), []);
  assert.deepEqual(faults({ ...good, headline: " ", dek: "", key_points: ["एक"] }).map((f) => f.split(" ").slice(0, 3).join(" ")), ["The headline is", "The subheadline (dek)", "The key numbers"]);
  const bad = faults({ ...good, sections: [{ heading: "", paragraphs: ["गृह मंत्री Shah ने नारियों से बात की, उनके भ्राता भी थे।"] }] }); assert.match(bad[0], /letters: Shah\./); assert.match(bad[1], /नारियों, भ्राता/);
  assert.match(faults(good, 500)[0], /^It had only/);
});
test("auto-publish holds an article without its subheadline or key numbers", async () => {
  const a = (await one("select id,dek,key_points from articles where origin='ai' order by id desc"))!, { reasonsToHold } = await import("../src/agent/auto.ts"), { settings } = await import("../src/db.ts");
  const missing = async () => (await reasonsToHold(a.id, await settings())).filter((r) => r.startsWith("Missing"));
  assert.deepEqual(await missing(), []);
  await run("update articles set dek='',key_points='[]' where id=?", a.id); assert.deepEqual(await missing(), ["Missing: subheadline, key numbers"]);
  await run("update articles set dek=?,key_points=? where id=?", a.dek, a.key_points, a.id);
});
test("news older than 20 hours is not collected, written or auto-published", async () => {
  const { fetchFeed, parseFeed } = await import("../src/agent/feeds.ts"), { draftCluster, windowOf } = await import("../src/agent/run.ts"), { reasonsToHold } = await import("../src/agent/auto.ts"), { settings } = await import("../src/db.ts");
  assert.equal(windowOf(await settings()), 20 * 3600e3);
  const item = (h: number) => `<item><title>ख़बर ${h} घंटे पुरानी</title><link>https://x/old-${h}</link><pubDate>${new Date(now() - h * 3600e3).toUTCString()}</pubDate></item>`, before = feeds.a; feeds.a = item(19) + item(21);
  await fetchFeed((await one("select * from feeds where outlet='संस्था a'"))!, windowOf(await settings())); feeds.a = before; assert.equal(parseFeed(`<rss><channel>${item(21)}</channel></rss>`).length, 1);
  assert.deepEqual((await all("select url from items where url like 'https://x/old-%'")).map((r) => r.url), ["https://x/old-19"]);
  const { id } = await run("insert into clusters(title,outlets,created_at,updated_at) values('पुरानी',3,?,?)", now(), now());
  for (const n of [1, 2, 3]) await run("insert into items(feed_id,outlet,url,title,published_at,fetched_at,cluster_id) values((select min(id) from feeds),?,?,'पुरानी',?,?,?)", `o${n}`, `https://x/stale-${n}`, now() - 21 * 3600e3, now(), id);
  assert.match((await draftCluster(id)).reason!, /more than 20 hours old/);
  // A waiting article counts from its newest report, not from later ones on the same story.
  const a = (await one("select id from articles where origin='ai' order by id desc"))!, old = async () => (await reasonsToHold(a.id, await settings())).some((r) => r.includes("20 hours old"));
  await run("update articles set cluster_id=?,created_at=? where id=?", id, now() + 1000, a.id); assert.equal(await old(), true);
  await run("update items set published_at=? where url='https://x/stale-2'", now() - 3600e3); assert.equal(await old(), false);
  await run("update items set fetched_at=? where url='https://x/stale-2'", now() + 60e3); assert.equal(await old(), true);
  assert.ok(!(await blockers(a.id)).join().includes("old"));
});
