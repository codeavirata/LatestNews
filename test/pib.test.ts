import "./setup.ts";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fetchFeed, readReleases } from "../src/agent/feeds.ts";
import { hindiVersion, isPib, PIB_FEEDS, releaseNumber } from "../src/agent/pib.ts";
import { all, migrate, one, run } from "../src/db.ts";

/* A pretend Press Information Bureau. Release text is invented for the test. */
const real = globalThis.fetch, asked: string[] = [];
const stamp = (t: number) => { const d = new Date(t + 5.5 * 3600e3), h = d.getUTCHours(); return `${d.getUTCDate()} ${"JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ")[d.getUTCMonth()]} ${d.getUTCFullYear()} ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")}${h < 12 ? "AM" : "PM"}`; };
const page = (title: string, text: string, hoursAgo: number, more = "", links = "") => `<h2>${title}</h2><div>Posted On:</div><div>${stamp(Date.now() - hoursAgo * 3600e3)} by PIB Delhi</div><p>${text}</p>${more}<span>(Release ID: 1)</span><div class="ReleaseLang">Read this release in: <a href='https://pib.gov.in/PressReleasePage.aspx?PRID=1' target="_blank">Urdu </a>${links}</div>`;
const img = '<img src="https://static.pib.gov.in/WriteReadData/userfiles/image/2026/a.jpg">', hindi = (n: number) => `<a href='https://pib.gov.in/PressReleasePage.aspx?PRID=${n}' target="_blank">\n Hindi_RJ </a>`;
const pages: Record<number, string> = {
  90: page("Fair opens in Jaipur", "English text", 1, img, hindi(91)), 91: page("जयपुर में मेला शुरू", "हिंदी में पूरी ख़बर", 1),
  80: page("New road opens", "Only in English", 2), 70: page("Old news", "Old", 24 * 9), 95: page("Bridge approved", "English", 1, img, hindi(96)), 96: page("पुल को मंज़ूरी", "पुल की ख़बर", 1),
};
const feed = (...n: number[]) => `<rss><channel>${n.map((x) => `<item><title>${/<h2>(.*?)<\/h2>/.exec(pages[x] ?? "<h2>Older still</h2>")![1]}</title><link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=${x}</link></item>`).join("")}</channel></rss>`;
before(async () => {
  await migrate(); assert.equal((await all("select 1 from feeds where official=1 and enabled=1")).length, 0); await run("update feeds set enabled=1");
  globalThis.fetch = (async (u: URL) => { asked.push(String(u)); const n = releaseNumber(String(u)); return new Response(String(u).endsWith("robots.txt") ? "" : n ? pages[n] : /Regid=3&/.test(String(u)) ? feed(96) : feed(95, 90, 80, 70, 60, 50)); }) as typeof fetch;
});
after(() => { globalThis.fetch = real; });

test("every office has a feed, marked as a government source", async () => {
  assert.equal(PIB_FEEDS.length, 28); assert.equal((await all("select 1 from feeds where official=1")).length, 28);
  assert.ok(isPib("https://www.pib.gov.in/x")); assert.ok(!isPib("https://pib.gov.in.evil.example/x")); assert.equal(hindiVersion(pages[80]), 0);
});
test("offices' releases are read once, in Hindi where there is a Hindi version, and old ones are skipped", async () => {
  for (const url of [PIB_FEEDS[0][1], PIB_FEEDS[1][1], PIB_FEEDS[2][1]]) await fetchFeed((await one("select * from feeds where url=?", url))!, 864e5);
  assert.equal((await all("select 1 from items")).length, 7);
  assert.equal(await readReleases(864e5), false);
  const by = Object.fromEntries((await all("select * from items")).map((i) => [releaseNumber(i.url), i]));
  assert.deepEqual([by[90].title, by[90].body], ["जयपुर में मेला शुरू", "हिंदी में पूरी ख़बर"]); assert.equal(JSON.parse(by[90].images).length, 1);
  assert.equal(by[95].page_status, "read in Hindi"); assert.equal(JSON.parse(by[96].images).length, 1);
  assert.equal(by[80].body, "Only in English"); for (const n of [70, 60, 50]) assert.deepEqual([by[n].page_status, by[n].published_at], ["too old", 0]);
  assert.ok(!asked.some((u) => /PRID=[56]0/.test(u))); assert.deepEqual(await all("select distinct outlet from items"), [{ outlet: "पीआईबी" }]);
});
