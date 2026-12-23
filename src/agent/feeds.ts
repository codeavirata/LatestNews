import { XMLParser } from "fast-xml-parser";
import { all, now, run, type Row } from "../db.ts";
import { decodeEntities, plain } from "../lib/text.ts";
import { politeFetch } from "./fetch.ts";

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
      added += (await run("insert or ignore into items(feed_id,outlet,url,title,summary,published_at,fetched_at) values(?,?,?,?,?,?,?)", feed.id, feed.outlet, i.url, i.title, i.summary, i.published, now())).changes;
    }
    await run("update feeds set last_fetch_at=?,last_ok_at=?,last_error='',last_count=? where id=?", now(), now(), items.length, feed.id);
    return { total: items.length, added };
  } catch (e) {
    const err = e as Error & { cause?: Error };
    await run("update feeds set last_fetch_at=?,last_error=? where id=?", now(), (err.cause?.message || err.message).slice(0, 300), feed.id);
    throw err;
  }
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

/** Reads the pages behind a story, only for outlets where an admin turned this on. */
export async function readPages(clusterId: number) {
  const items = await all("select i.id,i.url from items i join feeds f on f.id=i.feed_id where i.cluster_id=? and f.read_pages=1 and i.page_status='' order by i.published_at desc limit 5", clusterId);
  for (const i of items) {
    let status = "read", text = "";
    try {
      const r = extractArticle(await politeFetch(i.url, "text/html"));
      text = r.text; status = r.paywalled ? "paid, skipped" : text ? "read" : "no text found";
    } catch (e) { status = (e as Error).message.slice(0, 200); }
    await run("update items set body=?,page_status=? where id=?", text, status, i.id);
  }
}
