process.env.DATABASE_URL = ":memory:"; process.env.GEMINI_API_KEY = "test"; process.env.HTTPS_PROXY = "x"; process.env.NODE_USE_ENV_PROXY = "1";
import assert from "node:assert/strict";
import { before, test } from "node:test";
const { migrate, one, run, setSetting } = await import("../src/db.ts");
const { createArticle, saveArticle } = await import("../src/lib/content.ts");
const { fillPhoto, findPhoto, searchSubject } = await import("../src/agent/photos.ts");
const { searchLibrary } = await import("../src/agent/library.ts");
const { openImages } = await import("../src/agent/feeds.ts");
const { checkOpenverse, connectOpenverse, openverseState } = await import("../src/agent/openverse.ts");
const { aiSettings } = await import("../src/agent/ai.ts");

/** A PNG header is all the site reads to learn a picture's size. The address makes each picture's bytes its own. */
const png = (name: string, w = 1000, h = 660) => { const b = Buffer.alloc(200); Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b.write(name, 30); return b; };
const models = new Set<string>();
let best = 1, subjects = ["city bus", "bus"], asked: any[] = [], down = false, commons: object = {}, same = "", names = ["Sangam Vihar"], heads: object = {}, verified = false, open: object[] = [];
const calls: { u: string; init: any }[] = [];
globalThis.fetch = (async (input: any, init: any) => {
  const u = String(input?.url ?? input);
  if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
  if (/wiki|openverse/.test(u) && !/\.(jpg|png)$/.test(u)) calls.push({ u, init });
  if (u.includes("en.wikipedia.org")) return new Response(JSON.stringify({ query: { pages: heads } }));
  if (u.includes("openverse.org")) return new Response(JSON.stringify(u.includes("/register/") ? { client_id: "me", client_secret: "hush" } : u.includes("/token/") ? { access_token: "tok", expires_in: 36000 } : u.includes("/rate_limit/") ? { verified } : { results: open }));
  if (u.includes("commons.wikimedia.org")) return new Response(JSON.stringify({ query: { pages: commons } }));
  if (/\.(jpg|png)$/.test(u)) return new Response(png(same || u));
  models.add(u.match(/models\/([^:]+)/)?.[1] ?? "");
  if (down) return new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429 });
  const q = JSON.parse(init.body), sys = q.systemInstruction.parts[0].text; asked.push({ sys, parts: q.contents[0].parts });
  return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(sys.includes("Choose the one picture") ? { best, alt: "सड़क पर खड़ी एक बस" } : { names, subjects }) }] } }] }));
}) as typeof fetch;
const story = { title: "बस हादसा", dek: "सार", text: "बस पलट गई।", flags: ["death"] };
const publish = (slug: string, more: object = {}) => createArticle({ title: "बस की ख़बर", dek: "सार", body: "<p>बस पलटी।</p>", category: "desh", slug, tags: [], ...more }, { status: "published", published_at: Date.now() });
const cover = async (id: number) => one("select a.cover_id,a.photo_after,m.source,m.credit from articles a left join media m on m.id=a.cover_id where a.id=?", id);
before(migrate);

test("the photo library finds pictures of a subject and nothing else", () => {
  const r = searchLibrary("bus"); assert.ok(r.length >= 10); assert.ok(r.every((p) => p.source.startsWith("https://www.flickr.com/photos/") && p.author && /\/(train|test|validation)\/[0-9a-f]{16}\.jpg$/.test(p.url)));
  assert.ok(r.every((p) => /\bbus/i.test(`${p.title} ${p.labels.join(" ")}`)));
  assert.deepEqual(searchLibrary("quantum bus"), []); assert.deepEqual(searchLibrary("the"), []);
  const first = r[0].source; assert.ok(!searchLibrary("bus", (s) => s === first).some((p) => p.source === first));
});
test("stories on one subject each get a photo of their own, marked as representative", async () => {
  const ids = [await publish("bus-1"), await publish("bus-2"), await publish("bus-3")];
  for (const _ of ids) assert.equal(await fillPhoto(), true);
  assert.equal(await fillPhoto(), false);
  const got = await Promise.all(ids.map(cover)); assert.equal(new Set(got.map((g) => g!.source)).size, 3); assert.equal(new Set(got.map((g) => g!.cover_id)).size, 3);
  for (const g of got) assert.match(g!.credit, /^प्रतीकात्मक तस्वीर: .+, CC BY 2\.0$/);
});
test("the same picture under another address is not used again", async () => {
  same = "one picture"; const a = await publish("same-1"); await fillPhoto(); assert.ok((await cover(a))!.cover_id);
  const b = await publish("same-2"); await fillPhoto(); assert.equal((await cover(b))!.cover_id, null); same = "";
});
test("a story about a death gets no named place, and strict rules for its general photo", async () => {
  asked = []; const r = await findPhoto(await aiSettings(), story, []); assert.ok(r.id);
  const look = asked.find((x) => x.sys.includes("Choose the one picture")); assert.match(look.sys, /show no people as the main thing/); assert.equal(look.parts.filter((p: any) => p.inlineData).length, 3);
});
test("no photo is taken when none fits, and a broken search is tried again later", async () => {
  best = 0; const a = await publish("none"); await fillPhoto(); let c = (await cover(a))!; assert.equal(c.cover_id, null); assert.ok(c.photo_after > 1e15);
  best = 1; down = true; const b = await publish("later"); await fillPhoto(); c = (await cover(b))!; assert.equal(c.cover_id, null); assert.ok(c.photo_after < Date.now() + 7 * 3600e3 && c.photo_after > Date.now());
  down = false; await run("update articles set photo_after=0 where id=?", b); await fillPhoto(); assert.ok((await cover(b))!.cover_id);
  // A photo that an editor takes off does not come back.
  await saveArticle(b, { title: "बस की ख़बर", dek: "सार", body: "<p>बस पलटी।</p>", category: "desh", tags: [], cover_id: null }, 1, null);
  assert.equal(await fillPhoto(), false); assert.equal((await cover(b))!.cover_id, null);
});
test("a story whose photo search is switched off stays without one", async () => {
  await setSetting("photo_subject", "0"); await setSetting("photo_commons", "0"); const a = await publish("off"); await fillPhoto(); assert.equal((await cover(a))!.cover_id, null);
});
test("pictures by subject from Wikimedia Commons must allow commercial use", async () => {
  const file = (n: number, license: string) => ({ index: n, title: `File:Bus ${n}.jpg`, imageinfo: [{ url: `https://u/${n}.jpg`, descriptionurl: `https://commons.wikimedia.org/${n}`, mime: "image/jpeg", width: 1200, height: 800, extmetadata: { LicenseShortName: { value: license }, Artist: { value: "A" } } }] });
  commons = { a: file(1, "CC BY-SA 4.0"), b: file(2, "CC BY-NC 2.0"), c: file(3, "CC0"), d: file(4, "GFDL") };
  assert.deepEqual((await searchSubject("city bus")).map((c) => c.credit), ["प्रतीकात्मक तस्वीर: A, CC BY-SA 4.0, Wikimedia Commons", "प्रतीकात्मक तस्वीर: A, CC0, Wikimedia Commons"]);
});
test("photos use the light Gemini model, whatever reads the reports", async () => {
  await setSetting("photo_subject", "1"); await setSetting("agent_model_facts", "gemini-3.5-flash"); models.clear();
  assert.ok((await findPhoto(await aiSettings(), story, [])).id); assert.deepEqual([...models], ["gemini-3.1-flash-lite"]);
});

const file = (n: number, title: string, width = 1200, height = 800) => ({ index: n, title: `File:${title}.jpg`, imageinfo: [{ url: `https://u/${title}.jpg`, descriptionurl: `https://commons.wikimedia.org/${title}`, mime: "image/jpeg", width, height, extmetadata: { LicenseShortName: { value: "CC BY 3.0" }, Artist: { value: "Studio" } } }] });
const film = { title: "फ़िल्म की तारीख़", dek: "सार", text: "फ़िल्म आएगी।", flags: [] as string[] };
test("each person is looked up alone, and an upright portrait is welcome", async () => {
  await setSetting("photo_commons", "1"); names = ["Shah Rukh Khan", "Suhana Khan"]; heads = { 1: { pageimage: "SRK.jpg" } }; commons = { a: file(1, "SRK", 800, 1200) }; calls.length = 0;
  const r = await findPhoto(await aiSettings(), film, []); assert.equal(r.note, "photo from Wikimedia Commons");
  assert.equal((await one("select credit from media where id=?", r.id))!.credit, "फ़ाइल फ़ोटो: Studio, CC BY 3.0, Wikimedia Commons");
  const asked = calls.map((c) => new URL(c.u).searchParams); assert.ok(asked.some((q) => q.get("titles") === "Shah Rukh Khan|Suhana Khan")); assert.ok(asked.some((q) => q.get("titles") === "File:SRK.jpg"));
  assert.ok(asked.some((q) => q.get("gsrsearch") === '"Shah Rukh Khan" OR "Suhana Khan" filetype:bitmap'));
  heads = {}; commons = {};
});
test("Openverse is asked only after the owner connected it and opened the link in the email", async () => {
  calls.length = 0; await findPhoto(await aiSettings(), film, []); assert.ok(!calls.some((c) => c.u.includes("openverse")));
  await connectOpenverse("owner@example.org"); assert.equal(JSON.parse(calls.at(-1)!.init.body).email, "owner@example.org"); assert.equal(openverseState(await aiSettings()), "waiting");
  assert.equal(await checkOpenverse(), false); verified = true; assert.equal(await checkOpenverse(), true); assert.equal(openverseState(await aiSettings()), "on");
  const photo = (id: string, license: string, more: object = {}) => ({ title: id, url: `https://live.staticflickr.com/${id}.jpg`, foreign_landing_url: `https://www.flickr.com/photos/x/${id}`, creator: "Asha", license, license_version: "2.0", source: "flickr", width: 1000, height: 660, tags: [{ name: "film" }], ...more });
  open = [photo("nc", "by-nc"), photo("pdm", "pdm"), photo("odd", "by", { license_version: "x" }), photo("good", "by-sa")]; calls.length = 0;
  const r = await findPhoto(await aiSettings(), film, []); assert.equal(r.note, "photo from Openverse");
  const m = (await one("select credit,source from media where id=?", r.id))!; assert.equal(m.credit, "फ़ाइल फ़ोटो: Asha, CC BY-SA 2.0, Flickr"); assert.equal(m.source, "https://www.flickr.com/photos/x/good");
  const call = calls.find((c) => c.u.includes("/images/"))!; assert.equal(call.init.headers.authorization, "Bearer tok"); assert.equal(new URL(call.u).searchParams.get("license"), "by,by-sa,cc0");
  // A story about a death is never searched by name.
  calls.length = 0; await findPhoto(await aiSettings(), story, []); assert.ok(!calls.some((c) => /Sangam|Shah/.test(decodeURIComponent(c.u))));
});
test("a news site's own photo is used only when its page frees that very photo", async () => {
  const page = (image: object, more: object = {}) => `<script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", ...more, image: { "@type": "ImageObject", url: "/own.jpg", creditText: "Ravi", ...image } })}</script>`, by = "https://creativecommons.org/licenses/by/4.0/";
  assert.deepEqual(openImages(page({ license: by }), "https://news.example/a"), [{ url: "https://news.example/own.jpg", alt: "", license: "CC BY 4.0", by: "Ravi" }]);
  for (const no of [page({}), page({}, { license: by }), page({ license: "https://news.example/terms" }), page({ license: by.replace("/by/", "/by-nc/") }), page({ license: by.replace("/by/", "/by-nd/") }), page({ license: by, creditText: "" })]) assert.deepEqual(openImages(no, "https://news.example/a"), []);
  const item = (images: object[]) => [{ official: 0, outlet: "Example", title: "t", url: "https://news.example/a", images: JSON.stringify(images) }] as any;
  const r = await findPhoto(await aiSettings(), film, item(openImages(page({ license: by }), "https://news.example/a"))); assert.equal((await one("select credit from media where id=?", r.id))!.credit, "फ़ोटो: Ravi, CC BY 4.0");
  open = []; assert.doesNotMatch((await findPhoto(await aiSettings(), film, item([{ url: "https://news.example/own2.jpg", alt: "" }]))).note, /source's page$/);
});
test("one story downloads at most 14 pictures", async () => {
  best = 0; names = ["A B"]; heads = {}; commons = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [n, file(n, `many${n}`)])); let n = 0; const real = globalThis.fetch;
  globalThis.fetch = ((i: any, o: any) => { if (/\.(jpg|png)$/.test(String(i?.url ?? i))) n++; return real(i, o); }) as typeof fetch;
  await findPhoto(await aiSettings(), film, []); globalThis.fetch = real; best = 1; assert.ok(n > 5 && n <= 14, String(n));
});
