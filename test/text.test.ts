import "./setup.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHtml, fold, matches, similarity, slugify, unsupportedNumbers } from "../src/lib/text.ts";
import { extractArticle, parseFeed } from "../src/agent/feeds.ts";
import { parseRobots, robotsAllows } from "../src/agent/fetch.ts";

test("Hindi headlines become readable addresses", () => {
  assert.equal(slugify("दिल्ली में बारिश"), "dilli-men-barish");
  assert.equal(slugify("ज़मीन 2026"), "zamin-2026");
  assert.equal(slugify("!!!"), "khabar");
});
test("spelling variants compare equal", () => {
  assert.equal(fold("हिन्दी"), fold("हिंदी")); assert.equal(fold("ज़रूरी"), fold("जरूरी")); assert.equal(fold("२०२६"), "2026");
});
test("unsafe HTML never survives", () => {
  const h = cleanHtml(`<p onclick="x()">ठीक<script>alert(1)</script></p><a href="javascript:alert(1)">x</a><img src="https://other.site/a.jpg"><img src="/media/3" onerror="x">`);
  assert.ok(!/script|onclick|onerror|javascript|other\.site/.test(h)); assert.ok(h.includes('src="/media/3"'));
});
test("copied wording is caught, fresh wording is not", () => {
  const src = [{ outlet: "क", text: "मुख्यमंत्री ने सोमवार को राजधानी में नए अस्पताल का उद्घाटन किया और कहा कि इससे लाखों लोगों को फायदा होगा" }];
  assert.ok(similarity("मुख्यमंत्री ने सोमवार को राजधानी में नए अस्पताल का उद्घाटन किया और कहा कि इससे लाखों को राहत मिलेगी", src).longestRun >= 9);
  assert.ok(similarity("राजधानी को सोमवार को एक नया अस्पताल मिला। उद्घाटन मुख्यमंत्री ने किया।", src).longestRun < 6);
});
test("numbers missing from every report are listed", () => {
  assert.deepEqual(unsupportedNumbers("हादसे में 12 घायल, 3 गंभीर, लागत 1,200 करोड़", ["१२ लोग घायल", "1200 करोड़"]), ["3"]);
});
test("names do not count as copied, the words around them do", () => {
  const src = [{ outlet: "x", text: "केंद्रीय सड़क परिवहन और राजमार्ग मंत्री नितिन गडकरी ने बुधवार को नई सड़क की नींव रखी और काम की समय सीमा बताई" }], names = ["केंद्रीय सड़क परिवहन और राजमार्ग मंत्री", "नितिन गडकरी"];
  const own = "नई सड़क पर काम शुरू हो गया है। केंद्रीय सड़क परिवहन और राजमार्ग मंत्री नितिन गडकरी ने इसका शिलान्यास किया।", copied = "नितिन गडकरी ने बुधवार को नई सड़क की नींव रखी और काम की समय सीमा बताई";
  assert.ok(similarity(own, src).longestRun >= 9); assert.ok(similarity(own, src, names).longestRun < 4);
  const c = similarity(copied, src, names); assert.ok(c.longestRun >= 9); assert.match(c.passage, /नींव रखी/);
});
test("every passage shared with a source is found, not only the longest", () => {
  const src = [{ text: "बस अचानक दीवार से जा टकराई और लोग घायल हुए। पुलिस ने मौके पर पहुंचकर जांच शुरू कर दी है" }];
  const m = matches("कल सुबह बस अचानक दीवार से जा टकराई थी। बाद में पुलिस ने मौके पर पहुंचकर जांच शुरू की।", src);
  assert.deepEqual(m.passages.length, 2); assert.equal(m.hits, 2 + 3); assert.deepEqual(matches("कुछ और ही बात यहां लिखी है", src), { passages: [], hits: 0 });
});
test("RSS and Atom feeds are read", () => {
  const rss = parseFeed(`<?xml version="1.0"?><rss><channel><item><title><![CDATA[पहली &amp; ख़बर]]></title><link>https://a.in/1</link><description>&lt;p&gt;सार&lt;/p&gt;</description><pubDate>Wed, 23 Dec 2026 10:00:00 IST</pubDate></item></channel></rss>`, Date.parse("2027-01-01"));
  assert.deepEqual([rss[0].title, rss[0].summary, rss[0].url], ["पहली & ख़बर", "सार", "https://a.in/1"]);
  assert.equal(new Date(rss[0].published).toISOString(), "2026-12-23T04:30:00.000Z");
  assert.equal(parseFeed(`<feed><entry><title>दो</title><link rel="alternate" href="https://a.in/2"/><updated>2026-01-01T00:00:00Z</updated></entry></feed>`)[0].url, "https://a.in/2");
  assert.throws(() => parseFeed("<html><body>blocked</body></html>"));
});
test("robots.txt rules are followed", () => {
  const r = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.pdf$\n\nUser-agent: Other\nDisallow: /");
  assert.equal(robotsAllows(r, "/news"), true); assert.equal(robotsAllows(r, "/private/x"), false); assert.equal(robotsAllows(r, "/private/ok"), true); assert.equal(robotsAllows(r, "/a.pdf"), false); assert.equal(robotsAllows(r, "/a.pdf?x"), true);
  assert.equal(robotsAllows(parseRobots("User-agent: *\nAllow: /\n\nUser-agent: HindiNewsDeskBot\nDisallow: /"), "/x"), false);
});
test("paid pages are not read", () => {
  assert.deepEqual(extractArticle(`<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false,"articleBody":"${"क".repeat(500)}"}</script>`), { text: "", paywalled: true });
});
