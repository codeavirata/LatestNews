import { all, audit, now, one, run, settings, type Row } from "../db.ts";
import { config } from "../config.ts";
import { matches, cleanHtml, clip, dayKey, fold, parseList, plain, similarity, slugify, unsupportedNumbers, withoutShared, words } from "./text.ts";

const CARD = `a.id,a.slug,a.title,a.dek,a.category,a.published_at,a.updated_at,a.cover_id,a.author_id,a.is_sample,a.origin,
 c.name cat_name,c.color cat_color,m.alt cover_alt,m.width cover_w,m.height cover_h,u.name author_name,u.slug author_slug`;
const FROM = `from articles a join categories c on c.slug=a.category left join media m on m.id=a.cover_id left join users u on u.id=a.author_id`;

export const listPublished = (where = "1=1", args: any[] = [], limit = 20, offset = 0) =>
  all(`select ${CARD} ${FROM} where a.status='published' and ${where} order by a.published_at desc, a.id desc limit ? offset ?`, ...args, limit, offset);
export const countPublished = async (where = "1=1", args: any[] = []) =>
  Number((await one(`select count(*) n from articles a where a.status='published' and ${where}`, ...args))!.n);
export const TAGGED = "exists(select 1 from json_each(a.tags) where value=?)";
/** Tag pages with fewer stories only repeat the story itself, so search engines are asked to skip them. */
export const TAG_MIN = 3;
export const fullArticle = (where: string, ...args: any[]) =>
  one(`select a.*,c.name cat_name,c.color cat_color,m.alt cover_alt,m.credit cover_credit,m.source cover_source,m.width cover_w,m.height cover_h,
   u.name author_name,u.slug author_slug,u.bio author_bio,s.title series_title,s.slug series_slug
   ${FROM} left join series s on s.id=a.series_id where ${where}`, ...args);

/** Reads over the last three days, newer days counting more. */
export async function trending(limit = 10): Promise<Row[]> {
  const d = [0, 1, 2].map((n) => dayKey(now() - n * 864e5));
  const rows = await all(`select ${CARD}, sum(v.count * case v.day when ? then 3 when ? then 2 else 1 end) score ${FROM}
    join views v on v.article_id=a.id where a.status='published' and v.day in (?,?,?) group by a.id order by score desc, a.published_at desc limit ?`, d[0], d[1], ...d, limit);
  if (rows.length < limit) {
    const have = new Set(rows.map((r) => r.id));
    for (const r of await listPublished("1=1", [], limit * 2)) if (!have.has(r.id) && rows.length < limit) rows.push(r);
  }
  return rows;
}

export async function search(q: string, limit = 20, offset = 0): Promise<Row[]> {
  const terms = fold(q).match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0, 8);
  if (!terms?.length) return [];
  return all(`select ${CARD} ${FROM} join article_fts f on f.rowid=a.id where a.status='published' and article_fts match ?
    order by bm25(article_fts,8,4,1,4), a.published_at desc limit ? offset ?`, terms.map((t) => `"${t}"*`).join(" "), limit, offset);
}
export async function reindex(id: number) {
  await run("delete from article_fts where rowid=?", id);
  const a = await one("select title,dek,body,tags from articles where id=?", id);
  if (a) await run("insert into article_fts(rowid,title,dek,body,tags) values(?,?,?,?,?)", id, fold(a.title), fold(a.dek), fold(plain(a.body)), fold(parseList(a.tags).join(" ")));
}

export async function uniqueSlug(base: string, ignoreId = 0): Promise<string> {
  const b = slugify(base);
  for (let i = 1; ; i++) {
    const s = i === 1 ? b : `${b}-${i}`;
    if (!(await one("select 1 from articles where slug=? and id<>?", s, ignoreId))) return s;
  }
}

export interface ArticleInput {
  title: string; dek?: string; body?: string; key_points?: string[]; category: string; series_id?: number | null; author_id?: number | null;
  cover_id?: number | null; tags?: string[]; seo_title?: string; seo_description?: string; slug?: string; no_ads?: boolean; featured?: boolean;
}
const norm = (i: ArticleInput) => ({
  title: clip(i.title.trim(), 200), dek: (i.dek ?? "").trim().slice(0, 500), body: cleanHtml(i.body ?? ""),
  key_points: JSON.stringify((i.key_points ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6)), category: i.category,
  series_id: i.series_id || null, author_id: i.author_id || null, cover_id: i.cover_id || null,
  tags: JSON.stringify([...new Set((i.tags ?? []).map((s) => s.trim()).filter(Boolean))].slice(0, 10)),
  seo_title: (i.seo_title ?? "").trim().slice(0, 120), seo_description: (i.seo_description ?? "").trim().slice(0, 320),
  no_ads: i.no_ads ? 1 : 0, featured: i.featured ? 1 : 0,
});

export async function createArticle(i: ArticleInput, extra: { status?: string; origin?: string; cluster_id?: number; is_sample?: number; checks?: object; published_at?: number; user_id?: number | null } = {}): Promise<number> {
  const a = norm(i), t = now();
  const r = await run(`insert into articles(slug,title,dek,body,key_points,category,series_id,author_id,cover_id,tags,seo_title,seo_description,no_ads,featured,
    status,origin,cluster_id,is_sample,checks,created_at,updated_at,published_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    await uniqueSlug(i.slug || a.title), a.title, a.dek, a.body, a.key_points, a.category, a.series_id, a.author_id, a.cover_id, a.tags, a.seo_title, a.seo_description, a.no_ads, a.featured,
    extra.status ?? "draft", extra.origin ?? "human", extra.cluster_id ?? null, extra.is_sample ?? 0, JSON.stringify(extra.checks ?? {}), t, extra.published_at ?? t, extra.published_at ?? null);
  await snapshot(r.id, extra.user_id ?? null, "Created");
  await reindex(r.id);
  return r.id;
}

/** Saves edits. Returns null when someone else saved a newer version first. */
export async function saveArticle(id: number, i: ArticleInput, version: number, userId: number | null): Promise<number | null> {
  const a = norm(i);
  const old = await one("select published_at, slug, status, featured, cover_id from articles where id=?", id);
  if (!old) return null;
  // The composer only switches the lead on and off. Other places on the home page are set on their own page.
  if (!a.featured && old.featured > 1) a.featured = old.featured;
  // The address is fixed once an article has been public, so links keep working.
  const slug = old.published_at ? old.slug : (i.slug || a.title) ? await uniqueSlug(i.slug || a.title, id) : old.slug;
  const r = await run(`update articles set slug=?,title=?,dek=?,body=?,key_points=?,category=?,series_id=?,author_id=?,cover_id=?,tags=?,seo_title=?,seo_description=?,no_ads=?,featured=?,
    version=version+1,updated_at=?${old.cover_id && !a.cover_id ? ",photo_after=9e15" : ""} where id=? and version=?`,
    slug, a.title, a.dek, a.body, a.key_points, a.category, a.series_id, a.author_id, a.cover_id, a.tags, a.seo_title, a.seo_description, a.no_ads, a.featured, now(), id, version);
  if (!r.changes) return null;
  if (a.featured === 1 && old.status === "published") await onlyLead(id);
  const last = await one("select id,user_id,created_at,label from versions where article_id=? order by id desc limit 1", id);
  // Autosaves within ten minutes by one person share one history entry.
  if (last && last.label === "" && last.user_id === userId && now() - last.created_at < 10 * 60e3) await run("delete from versions where id=?", last.id);
  await snapshot(id, userId, "");
  await reindex(id);
  return version + 1;
}
/** Opens the credit of a general photo, one that shows the same kind of thing as the news and not the event itself. */
export const REPRESENTS = "प्रतीकात्मक तस्वीर";
/** A general photo carries its label on the page only, so shared links and search engines do not get it. */
export const general = (a: Row) => String(a.cover_credit ?? "").startsWith(REPRESENTS);
const onlyLead = (id: number) => run("update articles set featured=0 where id<>? and featured=1", id);
/** Removes an article with everything that hangs on it. */
export async function removeArticle(id: number) {
  await run("delete from article_fts where rowid=?", id);
  await run("update clusters set status='dismissed', article_id=null where article_id=?", id);
  await run("update assignments set article_id=null where article_id=?", id);
  for (const t of ["auto_decisions", "versions", "corrections", "bookmarks", "views", "notes", "editing"]) await run(`delete from ${t} where article_id=?`, id);
  await run("delete from articles where id=?", id);
}
export async function unpublish(id: number, userId: number | null) {
  await run("update articles set status='archived',featured=0,review_note='',publish_at=null,updated_at=?,version=version+1 where id=? and status='published'", now(), id);
  await audit(userId, "article.unpublish", `article:${id}`);
}

/** Stories an editor placed at the top of the home page, in order. The first one leads. */
export const pinned = async () => (await all("select id from articles where featured>0 and status='published' order by featured, published_at desc")).map((r) => Number(r.id));
export async function setPinned(ids: number[]) {
  await run("update articles set featured=0 where featured>0 and status='published'");
  for (const [i, id] of [...new Set(ids)].slice(0, 9).entries()) await run("update articles set featured=? where id=? and status='published'", i + 1, id);
}
/** The tags that recent stories share most, for the row under the menu. */
export const talking = async (limit = 10): Promise<string[]> =>
  (await all(`select t.value tag from (select tags,published_at from articles where status='published' order by published_at desc limit 60) a, json_each(a.tags) t
    group by t.value order by count(*) desc, max(a.published_at) desc limit ?`, limit)).map((r) => String(r.tag));

/** The breaking news line, or nothing once its time is over. */
export async function breaking(): Promise<{ text: string; href: string } | null> {
  const s = await settings();
  if (!s.breaking_text || Number(s.breaking_until) < now()) return null;
  const a = Number(s.breaking_article) ? await one("select slug from articles where id=? and status='published'", Number(s.breaking_article)) : null;
  return { text: s.breaking_text, href: a ? `/news/${a.slug}` : "" };
}

export async function snapshot(id: number, userId: number | null, label: string) {
  const a = await one("select title,dek,body,key_points,category,tags,seo_title,seo_description,cover_id from articles where id=?", id);
  await run("insert into versions(article_id,user_id,label,snapshot,created_at) values(?,?,?,?,?)", id, userId, label, JSON.stringify(a), now());
}

/* ---------- checks ---------- */
export interface Checks { headlines?: string[]; names?: string[]; passages?: string[]; similarity?: { overlapPct: number; longestRun: number; passage: string; outlet: string }; tooClose?: boolean; numbers?: string[]; flags?: string[]; outlets?: number; words?: number; official?: boolean; releaseOverlapPct?: number; single?: string[]; singleUsed?: boolean; unsupported?: string[]; unchecked?: boolean; cleared?: boolean; disagreements?: string[]; forced?: Forced }
/** An admin published the article although its wording was this close to a source. */
export interface Forced { by: number; at: number; longestRun: number; overlapPct: number }

/** Marks a report whose text was deleted. Its name and link stay with the article. */
export const CLEARED = "cleared";
const checkText = (a: { title: string; dek?: string; body?: string }, points: string[]) => [a.title, a.dek ?? "", points.join(". "), plain(a.body ?? "")].join(". ");
export interface Comparable { all: { outlet: string; official: boolean; text: string }[]; releases: { outlet: string; text: string }[]; outlets: { outlet: string; text: string }[] }
/** The reports behind a story, ready to compare wording with. Nothing once their text has been deleted. */
export async function comparable(clusterId: number): Promise<Comparable | null> {
  const rows = await all("select i.outlet,i.title,i.summary,i.body,i.page_status,f.official from items i join feeds f on f.id=i.feed_id where i.cluster_id=?", clusterId);
  // With part of the text gone a new comparison would say too little, so the last full one stands.
  if (rows.some((i) => i.page_status === CLEARED)) return null;
  const src = rows.map((i) => ({ outlet: i.outlet as string, official: !!i.official, text: `${i.title}. ${i.summary}. ${i.body}` }));
  // Government releases may be reused, so words an outlet took from one do not count as the outlet's own.
  const releases = src.filter((x) => x.official), outlets = src.filter((x) => !x.official).map((x) => ({ ...x, text: withoutShared(x.text, releases.map((r) => r.text)) }));
  return { all: src, releases, outlets };
}
export const isClose = (x: { longestRun: number; overlapPct: number }, s: Record<string, string>) => x.longestRun >= Number(s.similarity_run_words) || x.overlapPct >= Number(s.similarity_overlap_pct);
async function compare(clusterId: number, text: string, names: string[] = []): Promise<Checks> {
  const s = await settings(), c = await comparable(clusterId);
  if (!c) return { cleared: true };
  if (!c.all.length) return {};
  const { all: src, releases, outlets } = c, sim = similarity(text, outlets, names);
  return {
    similarity: sim, passages: isClose(sim, s) ? matches(text, outlets, names).passages.sort((a, b) => b.length - a.length).slice(0, 12) : [], tooClose: isClose(sim, s),
    numbers: unsupportedNumbers(text, src.map((x) => x.text)), outlets: new Set(src.map((x) => x.outlet)).size, official: releases.length > 0, releaseOverlapPct: similarity(text, releases).overlapPct, words: words(text).length,
  };
}
export async function runChecks(id: number): Promise<Checks> {
  const a = await one("select title,dek,body,key_points,cluster_id,checks from articles where id=?", id);
  if (!a?.cluster_id) return {};
  const text = checkText(a as any, parseList(a.key_points)), old: Checks = JSON.parse(a.checks || "{}"), checks: Checks = { ...old, ...(await compare(a.cluster_id, text, old.names)) };
  if (checks.cleared) {
    checks.words = words(text).length;
    // The block ends once the marked passage has been rewritten.
    if (checks.tooClose && checks.similarity?.passage && !words(text).join(" ").includes(words(checks.similarity.passage).join(" "))) checks.tooClose = false;
  }
  await run("update articles set checks=? where id=?", JSON.stringify(checks), id);
  return checks;
}
/** For edits to a live article, which must pass before they are saved. */
export async function wouldBlock(id: number, i: ArticleInput): Promise<string[]> {
  const out: string[] = [];
  if (!i.title.trim()) out.push("Add a headline.");
  if (plain(i.body ?? "").length < 200) out.push("The body is too short. Write at least 200 characters.");
  const a = await one("select cluster_id,checks from articles where id=?", id);
  if (!a?.cluster_id) return out;
  const old: Checks = JSON.parse(a.checks || "{}"), k = await compare(a.cluster_id, checkText(i, i.key_points ?? []), old.names), f = old.forced;
  // An admin let this article through. Edits are fine as long as they bring it no closer to the source than it was then.
  if (k.tooClose && !(f && k.similarity!.longestRun <= f.longestRun && k.similarity!.overlapPct <= f.overlapPct)) out.push("The wording is too close to a source. Rewrite the marked passage, then try again.");
  return out;
}

/** Why an article cannot go live yet. Empty means it can. `anyway` leaves out the wording check, and nothing else. */
export async function blockers(id: number, anyway = false): Promise<string[]> {
  const a = await one("select * from articles where id=?", id);
  if (!a) return ["The article no longer exists."];
  const out: string[] = [];
  if (!a.title.trim()) out.push("Add a headline.");
  if (plain(a.body).length < 200) out.push("The body is too short. Write at least 200 characters.");
  if ((await runChecks(id)).tooClose && !anyway) out.push("The wording is too close to a source. Press \"Reword close passages\" under Sources and checks, or rewrite the marked passage yourself.");
  return out;
}

export async function publish(id: number, userId: number | null, how = "publish"): Promise<string[]> {
  const why = await blockers(id);
  return why.length ? why : goLive(id, userId, how);
}
/** Publishes an article whose wording is too close to a source, because an admin decided so. Only a person can: auto-publish and the scheduler use `publish`. */
export async function publishAnyway(id: number, adminId: number): Promise<string[]> {
  const why = await blockers(id, true);
  if (why.length) return why;
  const k: Checks = JSON.parse((await one("select checks from articles where id=?", id))!.checks || "{}");
  if (!k.tooClose) return goLive(id, adminId, "publish");
  const { longestRun = 0, overlapPct = 0, outlet = "" } = k.similarity ?? {};
  await run("update articles set checks=? where id=?", JSON.stringify({ ...k, forced: { by: adminId, at: now(), longestRun, overlapPct } satisfies Forced }), id);
  return goLive(id, adminId, "publish_anyway", `Wording too close to ${outlet || "a source"}: ${longestRun} words in a row, ${overlapPct}% overlap`);
}
async function goLive(id: number, userId: number | null, how: string, detail = ""): Promise<string[]> {
  const t = now();
  await run("update articles set status='published', published_at=coalesce(published_at,?), updated_at=?, publish_at=null, reviewer_id=coalesce(?,reviewer_id), review_note='', version=version+1 where id=?", t, t, userId, id);
  if ((await one("select featured from articles where id=?", id))!.featured === 1) await onlyLead(id);
  await run("update assignments set done=1 where article_id=?", id);
  await snapshot(id, userId, "Published");
  await reindex(id);
  await audit(userId, `article.${how}`, `article:${id}`, detail);
  return [];
}

/** Publishes what people scheduled. `leave` holds articles that auto-publish keeps waiting. */
export async function publishDue(leave = new Set<number>()) {
  for (const a of await all("select id from articles where status='scheduled' and publish_at<=?", now())) {
    if (leave.has(Number(a.id))) continue;
    const why = await publish(a.id, null, "scheduled_publish");
    if (why.length) await run("update articles set status='review', publish_at=null, review_note=? where id=?", "Scheduled publish stopped: " + why.join(" "), a.id);
  }
}

export const articleUrl = (a: Row) => `${config.siteUrl}/news/${a.slug}`;
