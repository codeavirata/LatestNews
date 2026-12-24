import "./setup.ts";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { before, test } from "node:test";
import { app } from "../src/app.tsx";
import { all, migrate, setSetting } from "../src/db.ts";
import { createArticle } from "../src/lib/content.ts";
import { STOCK } from "../src/lib/stock.ts";

const page = async (p: string) => (await app.request(p)).text();
const photos = Object.values(STOCK).flat();
before(migrate);

test("a site with no articles still gives readers something on every page", async () => {
  assert.match(await page("/"), /class="topics"/);
  for (const p of ["/latest", "/trending", "/desh"]) { const h = await page(p); assert.match(h, /class="nothing"/, p); assert.match(h, /href="\/khel"/, p); }
  assert.ok(!(await page("/")).includes('action="/newsletter"'), "no newsletter form until email works");
});
test("every section has photos, and every photo has a file and a credit", async () => {
  for (const { slug } of await all<{ slug: string }>("SELECT slug FROM categories")) assert.ok(STOCK[slug]?.length, slug);
  for (const p of photos) { assert.ok(existsSync(`public/stock/${p.file}`), p.file); assert.ok(p.alt && p.author && p.license && p.source.startsWith("https://"), p.file); }
  assert.deepEqual(readdirSync("public/stock").sort(), photos.map((p) => p.file).sort());
  const h = await page("/photos"); for (const p of photos) assert.ok(h.includes(p.file), p.file);
});
test("a story without a photo shows a captioned section photo until the setting is off", async () => {
  await createArticle({ title: "मैच की ख़बर", dek: "सार", body: `<p>${"यह परीक्षण के लिए लिखा गया वाक्य है। ".repeat(12)}</p>`, category: "khel", slug: "match", tags: [] }, { status: "published", published_at: Date.now() - 1000 });
  assert.match(await page("/"), /\/stock\//); assert.match(await page("/news/match"), /प्रतीकात्मक तस्वीर/);
  await setSetting("stock_photos", "0");
  assert.ok(!(await page("/")).includes("/stock/")); assert.ok(!(await page("/news/match")).includes("प्रतीकात्मक तस्वीर"));
});
test("the front page shows the main story's key facts, and an article names its section", async () => {
  await createArticle({ title: "बजट की ख़बर", dek: "सार", body: `<p>${"यह परीक्षण के लिए लिखा गया वाक्य है। ".repeat(12)}</p>`, category: "karobar", slug: "budget", tags: [], key_points: ["पहला तथ्य", "दूसरा तथ्य"] } as any, { status: "published", published_at: Date.now() - 500 });
  assert.match(await page("/"), /class="facts"><li>पहला तथ्य<\/li><li>दूसरा तथ्य/);
  assert.match(await page("/news/budget"), /class="section" href="\/karobar">कारोबार/);
});
test("the row under the menu lists tags of published stories, commonest first", async () => {
  const tagged = (slug: string, tags: string[], status = "published") => createArticle({ title: `ख़बर ${slug}`, dek: "सार", body: `<p>${"यह परीक्षण के लिए लिखा गया वाक्य है। ".repeat(12)}</p>`, category: "desh", slug, tags }, { status, published_at: Date.now() - 900 } as any);
  assert.ok(!(await page("/")).includes('class="talk"'), "no row until there are enough tags");
  await tagged("t1", ["रेल", "मौसम", "खेती"]); await tagged("t2", ["मौसम", "बिजली"]); await tagged("t3", ["गुप्त"], "draft");
  const row = (await page("/")).match(/class="talk".*?<\/nav>/s)?.[0] ?? "";
  assert.ok(row.indexOf(">मौसम<") > 0 && row.indexOf(">मौसम<") < row.indexOf(">रेल<")); assert.ok(!row.includes("गुप्त"));
});
