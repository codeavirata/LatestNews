import { Hono } from "hono";
import { config } from "../config.ts";
import { all, categories, now, settings } from "../db.ts";
import { REPRESENTS, TAG_MIN } from "../lib/content.ts";
import { clip, escapeHtml as x, plain } from "../lib/text.ts";
import type { Env } from "../types.ts";

export const seo = new Hono<Env>();
const U = config.siteUrl;
const xml = (c: any, body: string) => c.body(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, 200, { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" });
const iso = (t: number) => new Date(t).toISOString();

seo.get("/robots.txt", (c) => c.text(`User-agent: *
Allow: /
Disallow: /account
Disallow: /admin
Disallow: /api/
Disallow: /auth/
Disallow: /login
Disallow: /signup
Disallow: /search
Disallow: /workspace

Sitemap: ${U}/sitemap.xml
Sitemap: ${U}/news-sitemap.xml
`));

seo.get("/ads.txt", async (c) => {
  const s = await settings();
  if (!/^ca-pub-\d{16}$/.test(s.ads_publisher)) return c.text("", 404);
  return c.text(`google.com, ${s.ads_publisher.replace(/^ca-/, "")}, DIRECT, f08c47fec0942fa0\n`);
});

const LIVE = "from articles a join categories c on c.slug=a.category where a.status='published' and a.is_sample=0";
seo.get("/sitemap.xml", async (c) => {
  // General photos are left out, as they are from shared links: their label stands on the page only. Cloudflare allows no LIKE pattern this long.
  const rows = await all(`select a.slug,a.updated_at,(select id from media where id=a.cover_id and instr(credit,'${REPRESENTS}')<>1) photo ${LIVE} order by a.published_at desc limit 45000`);
  const sections = await all(`select a.category slug,max(a.published_at) at ${LIVE} group by a.category`);
  const tags = await all(`select t.value tag,max(a.published_at) at from (select a.tags,a.published_at ${LIVE}) a, json_each(a.tags) t group by t.value having count(*)>=${TAG_MIN} order by count(*) desc limit 2000`);
  const desk = await all(`select 1 ${LIVE} and a.author_id is null limit 1`);
  const authors = await all("select distinct u.slug from users u join articles a on a.author_id=u.id where a.status='published' and a.is_sample=0");
  const series = await all("select distinct s.slug from series s join articles a on a.series_id=s.id where a.status='published' and a.is_sample=0");
  // A section without stories asks search engines to skip it, so it is not listed either.
  const newest = rows.length ? Math.max(...sections.map((k) => Number(k.at))) : 0;
  const lists: [string, number][] = [["/", newest], ...(newest ? [["/latest", newest] as [string, number]] : []), ...sections.map((k): [string, number] => [`/${k.slug}`, Number(k.at)]), ...tags.map((t): [string, number] => [`/tag/${encodeURIComponent(t.tag)}`, Number(t.at)])];
  const pages = ["/trending", ...series.map((s) => `/series/${s.slug}`), ...authors.map((s) => `/author/${s.slug}`), ...(desk.length ? ["/author/desk"] : []), "/about", "/contact", "/corrections", "/privacy", "/terms"];
  return xml(c, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${lists.map(([p, at]) => `<url><loc>${x(U + p)}</loc>${at ? `<lastmod>${iso(at)}</lastmod>` : ""}</url>`).join("\n")}
${pages.map((p) => `<url><loc>${U}${p}</loc></url>`).join("\n")}
${rows.map((r) => `<url><loc>${U}/news/${r.slug}</loc><lastmod>${iso(r.updated_at)}</lastmod>${r.photo ? `<image:image><image:loc>${U}/media/${r.photo}</image:loc></image:image>` : ""}</url>`).join("\n")}
</urlset>`);
});

/** Google News reads only articles from the last two days here. */
seo.get("/news-sitemap.xml", async (c) => {
  const s = await settings();
  const rows = await all(`select a.slug,a.title,a.published_at ${LIVE} and a.published_at>? order by a.published_at desc limit 1000`, now() - 2 * 864e5);
  return xml(c, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${rows.map((r) => `<url><loc>${U}/news/${r.slug}</loc><news:news><news:publication><news:name>${x(s.site_name)}</news:name><news:language>hi</news:language></news:publication><news:publication_date>${iso(r.published_at)}</news:publication_date><news:title>${x(r.title)}</news:title></news:news></url>`).join("\n")}
</urlset>`);
});

async function rss(c: any, path: string, title: string, where = "", args: any[] = []) {
  const s = await settings();
  const rows = await all(`select a.slug,a.title,a.dek,a.body,a.published_at,c.name cat ${LIVE} ${where} order by a.published_at desc limit 30`, ...args);
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${x(title)}</title><link>${U}</link><description>${x(s.site_description)}</description><language>hi-IN</language>
<atom:link href="${U}${path}" rel="self" type="application/rss+xml"/>
${rows.map((r) => `<item><title>${x(r.title)}</title><link>${U}/news/${r.slug}</link><guid isPermaLink="true">${U}/news/${r.slug}</guid><category>${x(r.cat)}</category><pubDate>${new Date(r.published_at).toUTCString()}</pubDate><description>${x(r.dek || clip(plain(r.body), 200))}</description></item>`).join("\n")}
</channel></rss>`, 200, { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300" });
}
seo.get("/rss.xml", async (c) => rss(c, "/rss.xml", (await settings()).site_name));
seo.get("/rss/:cat{[a-z]+\\.xml}", async (c) => {
  const slug = c.req.param("cat").replace(".xml", ""), cat = (await categories()).find((k) => k.slug === slug);
  return cat ? rss(c, `/rss/${slug}.xml`, `${(await settings()).site_name}: ${cat.name}`, "and a.category=?", [slug]) : c.notFound();
});

seo.get("/llms.txt", async (c) => {
  const s = await settings();
  const rows = await all(`select a.slug,a.title,a.dek ${LIVE} order by a.published_at desc limit 30`);
  return c.text(`# ${s.site_name} (${s.site_name_hi})

> ${s.site_description}

Language: Hindi (hi-IN). Reading is free and needs no account. Corrections are listed on their own page.

## Sections
${(await categories()).map((k) => `- [${k.name}](${U}/${k.slug}): ${k.blurb}`).join("\n")}

## Latest articles
${rows.map((r) => `- [${r.title}](${U}/news/${r.slug})${r.dek ? `: ${r.dek}` : ""}`).join("\n") || "- None yet"}

## About
- [User policy and terms](${U}/terms)
- [Corrections](${U}/corrections)
- [About](${U}/about)
- [RSS feed](${U}/rss.xml)
`);
});
