import "./setup.ts";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { app } from "../src/app.tsx";
import { migrate, run, setSetting } from "../src/db.ts";
import { createArticle, REPRESENTS } from "../src/lib/content.ts";

const body = `<p>${"यह परीक्षण के लिए लिखा गया वाक्य है। ".repeat(12)}</p>`;
const get = async (p: string) => (await app.request(p)).text();
const robots = (h: string) => /<meta name="robots" content="([^"]*)"/.exec(h)![1];
const title = (h: string) => /<title>([^<]*)/.exec(h)![1];
const photo = async (credit: string) => (await run("insert into media(mime,bytes,alt,credit,width,height,size,created_at) values('image/png',?,'तस्वीर',?,10,10,1,1)", new Uint8Array([1]), credit)).id;

before(async () => {
  await migrate();
  const own = await photo("PIB"), general = await photo(`${REPRESENTS}: कोई`);
  const add = (slug: string, x: object, e: object = {}) => createArticle({ title: slug, body, category: "desh", slug, ...x }, { status: "published", published_at: Date.now() - 1000, ...e });
  await add("one", { seo_title: "खोज वाला शीर्षक", tags: ["मौसम", "एक & अकेला"], cover_id: own });
  await add("two", { tags: ["मौसम"], cover_id: general });
  await add("three", { tags: ["मौसम"] });
  await add("sample", { category: "khel" }, { is_sample: 1 });
});

test("search engines may list real pages, and only those", async () => {
  for (const p of ["/", "/latest", "/desh", "/news/one", "/tag/मौसम", "/about"]) { const h = await get(p); assert.match(robots(h), /^index/, p); assert.match(h, /rel="canonical"/, p); }
  for (const p of ["/sehat", "/search", "/news/sample", `/tag/${encodeURIComponent("एक & अकेला")}`]) { const h = await get(p); assert.match(robots(h), /^noindex/, p); assert.doesNotMatch(h, /rel="canonical"/, p); }
  await setSetting("noindex", "1"); assert.match(robots(await get("/")), /^noindex/); await setSetting("noindex", "0");
});
test("titles for search say more than the ones on the page", async () => {
  const one = await get("/news/one");
  assert.equal(title(one), "खोज वाला शीर्षक | Latest News"); assert.match(one, /property="og:title" content="one"/);
  assert.equal(title(await get("/news/two")), "two | Latest News");
  assert.equal(title(await get("/desh")), "देश की ताज़ा ख़बरें, हिंदी समाचार | Latest News");
});
test("the sitemap lists what can be found, without general photos", async () => {
  const x = await get("/sitemap.xml"), locs = [...x.matchAll(/<loc>([^<]*)/g)].map((m) => decodeURI(m[1].replace("http://localhost:3000", "")));
  for (const p of ["/", "/latest", "/desh", "/tag/मौसम", "/news/one", "/author/desk"]) assert.ok(locs.includes(p), p);
  for (const p of ["/khel", "/sehat", "/news/sample"]) assert.ok(!locs.includes(p), p);
  assert.equal(new Set(locs).size, locs.length); assert.ok(!locs.some((p) => p.includes("अकेला")));
  assert.equal(x.match(/<image:image>/g)!.length, 1);
});
test("each page has one address", async () => {
  const r = await app.request("/desh/?page=2"); assert.equal(r.status, 301); assert.equal(r.headers.get("location"), "/desh?page=2");
  assert.notEqual((await app.request("//evil.example/")).status, 301);
  assert.equal((await app.request("/")).headers.get("x-robots-tag"), null);
  assert.equal((await app.request("https://trial.example/")).headers.get("x-robots-tag"), "noindex");
});
