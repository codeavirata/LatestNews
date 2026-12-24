process.env.DATABASE_URL = ":memory:"; process.env.GEMINI_API_KEY = "test"; process.env.HTTPS_PROXY = "x"; process.env.NODE_USE_ENV_PROXY = "1";
import assert from "node:assert/strict";
import { before, test } from "node:test";
const { migrate, one, run, setSetting } = await import("../src/db.ts");
const { createArticle, saveArticle } = await import("../src/lib/content.ts");
const { fillPhoto, findPhoto, searchSubject } = await import("../src/agent/photos.ts");
const { searchLibrary } = await import("../src/agent/library.ts");
const { aiSettings } = await import("../src/agent/ai.ts");

/** A PNG header is all the site reads to learn a picture's size. The address makes each picture's bytes its own. */
const png = (name: string, w = 1000, h = 660) => { const b = Buffer.alloc(200); Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b.write(name, 30); return b; };
const models = new Set<string>();
let best = 1, subjects = ["city bus", "bus"], asked: any[] = [], down = false, commons: object = {}, same = "";
globalThis.fetch = (async (input: any, init: any) => {
  const u = String(input?.url ?? input);
  if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
  if (u.includes("commons.wikimedia.org")) return new Response(JSON.stringify({ query: { pages: commons } }));
  if (/\.(jpg|png)$/.test(u)) return new Response(png(same || u));
  models.add(u.match(/models\/([^:]+)/)?.[1] ?? "");
  if (down) return new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429 });
  const q = JSON.parse(init.body), sys = q.systemInstruction.parts[0].text; asked.push({ sys, parts: q.contents[0].parts });
  return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(sys.includes("Choose the one picture") ? { best, alt: "सड़क पर खड़ी एक बस" } : { name: "Sangam Vihar", subjects }) }] } }] }));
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
