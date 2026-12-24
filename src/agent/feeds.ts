import { XMLParser } from "fast-xml-parser";
import { all, now, one, run, type Row } from "../db.ts";
import { decodeEntities, plain } from "../lib/text.ts";
import { politeFetch } from "./fetch.ts";
import { hindiVersion, isPib, pageUrl, PIB, releaseNumber, releaseUrl } from "./pib.ts";

export interface FeedItem { title: string; url: string; summary: string; published: number }

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", processEntities: false, isArray: (n) => n === "item" || n === "entry" || n === "link" });
const txt = (v: any): string => (v == null ? "" : typeof v === "object" ? txt(v["#text"]) : String(v));
const clean = (v: any) => plain(decodeEntities(txt(v).replace(/<!\[CDATA\[|\]\]>/g, ""))).replace(/\n/g, " ").trim();

export function parseFeed(src: string, at = now()): FeedItem[] {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(src.slice(0, 5000))) throw new Error("This address did not return an RSS or Atom feed");
  const d = xml.parse(src);
  const list: any[] = d.rss?.channel?.item ?? d.feed?.entry ?? d["rdf:RDF"]?.item ?? [];
  const out: FeedItem[] = [];
  for (const it of list) {
    const link = [it.link].flat().map((l: any) => (typeof l === "object" ? (l["@rel"] && l["@rel"] !== "alternate" ? "" : l["@href"] ?? txt(l)) : String(l ?? ""))).find(Boolean) || (/^https?:/.test(txt(it.guid)) ? txt(it.guid) : "");
    const url = decodeEntities(String(link)).trim(), title = clean(it.title);
    if (!title || !/^https?:\/\//.test(url)) continue;
    let summary = clean(it["content:encoded"] ?? it.description ?? it.summary ?? it.content);
    if (summary === title) summary = "";
    const t = Date.parse(txt(it.pubDate ?? it.published ?? it.updated ?? it["dc:date"]).replace(/\bIST\b/, "+0530"));
    out.push({ title, url, summary: summary.slice(0, 3000), published: Number.isFinite(t) ? Math.min(t, at) : at });
  }
  return out;
}

export async function fetchFeed(feed: Row, windowMs: number): Promise<{ total: number; added: number }> {
  try {
    const items = parseFeed(await politeFetch(feed.url, "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5"));
    let added = 0;
    for (const i of items.slice(0, 100)) {
      if (i.published < now() - windowMs) continue;
      // All offices are one source, so the same news from two of them does not count twice.
      const pib = isPib(i.url) && releaseNumber(i.url);
      if (pib) i.url = releaseUrl(pib);
      if (await one("select 1 from seen where url=?", i.url)) { await run("update seen set at=? where url=? and at<?", now(), i.url, now() - 864e5); continue; }
      added += (await run("insert or ignore into items(feed_id,outlet,url,title,summary,published_at,fetched_at) values(?,?,?,?,?,?,?)", feed.id, pib ? PIB : feed.outlet, i.url, i.title, i.summary, i.published, now())).changes;
    }
    await run("update feeds set last_fetch_at=?,last_ok_at=?,last_error='',last_count=? where id=?", now(), now(), items.length, feed.id);
    return { total: items.length, added };
  } catch (e) {
    const err = e as Error & { cause?: Error };
    await run("update feeds set last_fetch_at=?,last_error=? where id=?", now(), (err.cause?.message || err.message).slice(0, 300), feed.id);
    throw err;
  }
}

/** The licence behind a Creative Commons address, when it lets a site with ads use and crop the picture. */
export function openLicence(address: unknown): string {
  const m = /^https?:\/\/creativecommons\.org\/(?:licenses\/(by|by-sa)\/(\d\.\d)|publicdomain\/(zero)\/1\.0)(?:\/|$)/i.exec(String(address ?? "").trim());
  return !m ? "" : m[3] ? "CC0" : `CC ${m[1].toUpperCase()} ${m[2]}`;
}
/** Pictures that a page's own description of them puts under an open licence. A licence for the text or the whole page does not count, since its photos may belong to an agency. */
export function openImages(html: string, page: string): PageImage[] {
  const out: PageImage[] = [], text = (v: any): string => (Array.isArray(v) ? text(v[0]) : typeof v === "object" && v ? text(v.name) : plain(decodeEntities(String(v ?? "")))).slice(0, 300);
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o: any) => {
        if (!o || typeof o !== "object") return;
        if ([o["@type"]].flat().some((t) => t === "ImageObject" || t === "Photograph")) {
          const license = openLicence(o.license?.["@id"] ?? o.license?.url ?? o.license), at = o.contentUrl ?? o.url, by = text(o.creditText) || text(o.creator) || text(o.author);
          if (license && typeof at === "string" && (by || license === "CC0")) { const url = new URL(at, page).href; if (/^https?:/.test(url) && !out.some((x) => x.url === url)) out.push({ url, alt: text(o.caption) || text(o.description) || text(o.name), license, by }); }
        }
        Object.values(o).forEach(walk);
      };
      walk(JSON.parse(m[1]));
    } catch { /* Broken markup on the page: no licence can be read from it. */ }
  }
  return out.slice(0, 6);
}

/** Main text of an article page, or "" when it is marked as paid content. */
export function extractArticle(html: string): { text: string; paywalled: boolean } {
  let body = "", paywalled = false;
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o: any) => {
        if (!o || typeof o !== "object") return;
        if (o.isAccessibleForFree === false || /^false$/i.test(String(o.isAccessibleForFree))) paywalled = true;
        if (typeof o.articleBody === "string" && o.articleBody.length > body.length) body = plain(decodeEntities(o.articleBody));
        Object.values(o).forEach(walk);
      };
      walk(JSON.parse(m[1]));
    } catch { /* Broken markup on the page: fall back to its paragraphs. */ }
  }
  if (paywalled) return { text: "", paywalled };
  if (body.length < 300) {
    const scope = /<article[\s\S]*?<\/article>/i.exec(html)?.[0] ?? html;
    body = [...scope.matchAll(/<p[\s>][\s\S]*?<\/p>/gi)].map((m) => plain(m[0])).filter((p) => p.length > 60).join("\n");
  }
  return { text: body.slice(0, 8000), paywalled };
}

/** `license` and `by` are set when an outlet's page itself puts this one picture under an open licence. */
export interface PageImage { url: string; alt: string; license?: string; by?: string }
export interface Release { text: string; images: PageImage[]; published: number | null }

const IST = 5.5 * 3600e3, MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
/**
 * A government page. On a Press Information Bureau release the text stands between the line with its date and the line with its ID,
 * and its own pictures lie in one folder, apart from the banners around it.
 */
export function extractRelease(html: string, url: string): Release {
  const from = /(?:प्रविष्टि तिथि|Posted On)\s*:/i.exec(html);
  const rest = from ? html.slice(from.index) : "", end = /\((?:रिली[^<\s]{1,3}\s*आईडी|Release ID)/i.exec(rest);
  if (!from || !end) return { text: extractArticle(html).text, images: [], published: null };
  const part = rest.slice(0, end.index);
  const d = /(\d{1,2})\s+([A-Z]{3})[A-Z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(plain(part)), month = d ? MONTHS.indexOf(d[2].toUpperCase()) : -1;
  const published = d && month >= 0 ? Date.UTC(+d[3], month, +d[1], (+d[4] % 12) + (/pm/i.test(d[6]) ? 12 : 0), +d[5]) - IST : null;
  const images: PageImage[] = [];
  for (const m of part.matchAll(/<img\b[^>]*>/gi)) {
    const at = (n: string) => decodeEntities(new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)`, "i").exec(m[0])?.[1] ?? "");
    let src: URL; try { src = new URL(at("src"), url); } catch { continue; }
    if (/\/WriteReadData\/userfiles\//i.test(src.pathname) && !images.some((i) => i.url === src.href)) images.push({ url: src.href, alt: /press release/i.test(at("alt")) ? "" : at("alt") });
  }
  const lines = plain(part).split("\n").slice(1);
  // The release ends with stars and the initials of the people who typed it.
  const stars = lines.findLastIndex((l) => /^[*\s]{3,}$/.test(l));
  return { text: (stars > 0 ? lines.slice(0, stars) : lines).filter((l) => !/^(\d{1,2} [A-Z]{3} \d{4}.*)?by PIB/i.test(l)).join("\n").slice(0, 14000), images: images.slice(0, 12), published };
}

/** Free Cloudflare plans allow 50 requests in one go, so a run reads its pages in small groups. */
export const PAGES_AT_ONCE = 15;
/** Marks a report that will not be used. It stays listed, so the next run does not read it again. */
const skip = (id: number, why: string) => run("update items set page_status=?,published_at=0 where id=?", why, id);
/** Reads new government releases in full. Their feeds hold only titles, too little to match them with other reports. Returns whether more wait. */
export async function readReleases(windowMs: number): Promise<boolean> {
  const from = now() - windowMs, waiting = await all("select i.*,f.official from items i join feeds f on f.id=i.feed_id where f.official=1 and f.enabled=1 and i.page_status='' and i.cluster_id is null order by i.id desc");
  waiting.sort((a, b) => releaseNumber(b.url) - releaseNumber(a.url));
  let old = 0;
  for (const i of waiting.slice(0, PAGES_AT_ONCE)) {
    const n = releaseNumber(i.url);
    if (n && n < old) continue;
    // Feeds of small offices reach back for weeks. Numbers rise with time, so everything below an old release is old too.
    if ((await readItem(i)) < from) { await skip(i.id, "too old"); old = Math.max(old, n); }
  }
  if (old) for (const i of waiting) if (releaseNumber(i.url) && releaseNumber(i.url) < old) await skip(i.id, "too old");
  return !!(await one("select 1 from items i join feeds f on f.id=i.feed_id where f.official=1 and f.enabled=1 and i.page_status='' and i.cluster_id is null"));
}
/** Returns when the report was published. */
async function readItem(i: Row): Promise<number> {
  let status = "read", text = "", images: PageImage[] = [], { summary, title } = i, published = Number(i.published_at);
  try {
    const n = i.official && isPib(i.url) ? releaseNumber(i.url) : 0;
    const html = await politeFetch(n ? pageUrl(n) : i.url, "text/html");
    if (i.official) {
      let r = extractRelease(html, i.url);
      const hindi = n && !DEVANAGARI.test(title) ? hindiVersion(html) : 0;
      if (hindi) {
        const same = await one("select id,images from items where url=?", releaseUrl(hindi));
        if (same) {
          // The English version often has photos that the Hindi one lacks.
          if (same.images === "[]" && r.images.length) await run("update items set images=? where id=?", JSON.stringify(r.images), same.id);
          await skip(i.id, "read in Hindi");
          return now();
        }
        const page = await politeFetch(pageUrl(hindi), "text/html"), h = extractRelease(page, i.url), name = releaseTitle(page);
        if (h.text && DEVANAGARI.test(name)) { r = { ...h, images: h.images.length ? h.images : r.images, published: h.published ?? r.published }; title = name; }
      }
      ({ text, images } = r); summary ||= text.slice(0, 1500); published = r.published ? Math.min(r.published, now()) : published;
      if (!text) status = "no text found";
    } else {
      const r = extractArticle(html);
      text = r.text; if (!r.paywalled) images = openImages(html, i.url); status = r.paywalled ? "paid, skipped" : text ? "read" : "no text found";
    }
  } catch (e) { status = (e as Error).message.slice(0, 200); }
  await run("update items set title=?,body=?,page_status=?,images=?,summary=?,published_at=? where id=?", title, text, status, JSON.stringify(images), summary, published, i.id);
  return published;
}
export const DEVANAGARI = /[\u0900-\u097F]/;
export const releaseTitle = (html: string) => plain(/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(html)?.[1] ?? "").replace(/\n/g, " ");
/** Reads the pages behind a story, for outlets where this is turned on. */
export async function readPages(clusterId: number) {
  for (const i of await all("select i.*,f.official from items i join feeds f on f.id=i.feed_id where i.cluster_id=? and (f.read_pages=1 or f.official=1) and i.page_status='' order by f.official desc, i.published_at desc limit 8", clusterId)) await readItem(i);
}
