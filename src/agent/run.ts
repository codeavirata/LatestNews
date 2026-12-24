import { all, audit, categories, now, one, run, settings, type Row } from "../db.ts";
import { background } from "#platform";
import { CLEARED, comparable, createArticle, runChecks } from "../lib/content.ts";
import { escapeHtml, matches } from "../lib/text.ts";
import { decide } from "./auto.ts";
import { EDITOR_BRIEF } from "./brief.ts";
import { clusterItems, clusterItemsOf, detach, mergeStories } from "./cluster.ts";
import { DEVANAGARI, fetchFeed, readPages, readReleases } from "./feeds.ts";
import { aiName, aiSettings } from "./ai.ts";
import { QuotaError } from "./gemini.ts";
import { cleanNames, rewordClose } from "./reword.ts";
import { DONE, dropUnusedPhotos, findPhoto } from "./photos.ts";
import { checkStory, draftWords, findFacts, hindiTitles, scoreStories, writeStory, type Fact } from "./write.ts";

/** Stories the agent may write about, by where their facts come from. */
export const SOURCES = [["official_first", "Government sources first, then stories several outlets share"], ["official_only", "Only stories with a government source"], ["any", "Any story that enough outlets share"]] as const;
const OFFICIAL = "exists(select 1 from items i join feeds f on f.id=i.feed_id where i.cluster_id=c.id and f.official=1 and i.body<>'')";
const qualifies = (s: Record<string, string>) => (s.agent_sources === "official_only" ? OFFICIAL : s.agent_sources === "any" ? "c.outlets>=?1" : `(c.outlets>=?1 or ${OFFICIAL})`);
const minOutlets = (s: Record<string, string>) => Math.max(2, Number(s.agent_min_outlets));

/** How far back reports count as news. Never longer than they are kept. */
export const windowOf = (s: Record<string, string>) => Math.min(Number(s.agent_window_hours), Number(s.agent_keep_hours)) * 3600e3;

/** Start times of drafts in progress. One that was cut off stops counting after a while. */
const drafts = new Set<{ at: number }>();
const drafting = () => [...drafts].some((d) => d.at > now() - 15 * 60e3);
const inWork = async <T,>(job: () => Promise<T>): Promise<T> => { const d = { at: now() }; drafts.add(d); try { return await job(); } finally { drafts.delete(d); } };
/** Runs a draft or a rewrite without keeping the page waiting: it can take minutes, and leaving the page must not cut it off. */
export function later(key: string, job: () => Promise<{ id?: number; reason?: string }>, failed: (why: string) => Promise<unknown>): boolean {
  // Pressing the button again while the story waits its turn does not write it twice.
  if ((waiting.get(key) ?? 0) > now() - LOST) return false;
  waiting.set(key, now());
  background(async () => { try { const r = await job(); if (!r.id) await failed(r.reason ?? "Nothing was written."); } catch (e) { await failed((e as Error).message); } finally { waiting.delete(key); } });
  return true;
}
const waiting = new Map<string, number>();
/** Cloudflare ends a job after 15 minutes. One that has been silent for longer is dead. */
const LOST = 16 * 60e3;
/** Turns one story into a draft for review. Returns the article id, or a reason it was left. */
export async function draftCluster(clusterId: number, userId: number | null = null) {
  return inWork(() => makeDraft(clusterId, userId));
}
/** Writes an unpublished AI draft again from its reports. The old one moves to the archive. */
export async function redraft(articleId: number, userId: number): Promise<{ id?: number; reason?: string }> {
  const a = await one("select id,cluster_id,status,origin from articles where id=?", articleId);
  if (!a || a.origin !== "ai" || !a.cluster_id || !["draft", "review"].includes(a.status)) return { reason: "Only an unpublished AI draft can be written again." };
  const texts = await all("select page_status from items where cluster_id=?", a.cluster_id);
  if (!texts.length || texts.some((i) => i.page_status === CLEARED)) return { reason: "The reports behind this draft have been deleted, so it cannot be written again." };
  return inWork(async () => {
    const r = await makeDraft(a.cluster_id, userId, articleId);
    if (!r.id) return r;
    await run("update articles set status='archived',updated_at=?,version=version+1 where id=?", now(), articleId);
    await run("delete from auto_decisions where article_id=?", articleId);
    await audit(userId, "agent.redraft", `article:${articleId}`, `article:${r.id}`);
    return r;
  });
}
async function makeDraft(clusterId: number, userId: number | null, instead = 0): Promise<{ id?: number; reason?: string; note?: string }> {
  const s = await aiSettings();
  const cluster = await one("select * from clusters where id=?", clusterId);
  if (!cluster) return { reason: "The story no longer exists." };
  if (cluster.article_id && Number(cluster.article_id) !== instead) return { reason: "This story already has a draft." };
  const cap = Number(s.agent_daily_calls), capFacts = Number(s.agent_daily_calls_facts);
  await readPages(clusterId);
  // At most two reports per outlet, so no single one dominates.
  const per: Record<string, number> = {};
  let items = (await clusterItemsOf(clusterId)).filter((i) => (per[i.outlet] = (per[i.outlet] ?? 0) + 1) <= 2).slice(0, 8);
  const leave = async (reason: string) => { if (!instead) await run("update clusters set status='thin', note=? where id=?", reason, clusterId); return { reason }; };
  // Reports can grow too old between two cleanups. A rewrite of a draft may still use what is left.
  if (!instead) items = items.filter((i) => Number(i.published_at) > now() - windowOf(s));
  if (!items.length) return leave(`The news is more than ${s.agent_keep_hours} hours old.`);
  const tooFew = () => !items.some((i) => i.official && i.body) && (s.agent_sources === "official_only" || new Set(items.map((i) => i.outlet)).size < minOutlets(s));
  if (tooFew()) return leave("Too few outlets have reported this.");

  const facts = await findFacts(s.agent_model_facts, capFacts, items);
  const numbered = items, elsewhere = numbered.filter((_, n) => facts.other_event.includes(n + 1));
  if (elsewhere.length) {
    if (elsewhere.length === items.length) return leave("The reports turned out to be about different events.");
    await detach(elsewhere, clusterId);
    items = items.filter((i) => !elsewhere.includes(i));
    if (tooFew()) return leave("Too few reports turned out to be about the same event.");
  }
  const from = (f: Fact) => f.reports.map((n) => numbered[n - 1]).filter((i) => i && items.includes(i));
  const known = facts.facts.filter((f) => from(f).length);
  // A fact is firm when the government states it or two outlets do.
  const firm = (f: Fact) => from(f).some((i) => i.official) || new Set(from(f).map((i) => i.outlet)).size >= 2;
  const confirmed = known.filter(firm), single = known.filter((f) => !firm(f)), useSingle = s.agent_use_single === "1" && single.length > 0;
  if (confirmed.length < 3) return leave("Fewer than three facts are confirmed by a government source or by two outlets.");
  // About 25 words come out of one fact. Fewer facts cannot fill a story, so no writing call is spent on them.
  const least = Number(s.agent_min_words), usable = confirmed.length + (useSingle ? single.length : 0);
  if (usable < Math.min(10, Math.floor(least / 25)) && !items.some((i) => i.official && i.body)) return leave(`The reports hold only ${usable} facts, too few for a full story.`);

  const cats = await categories(), src = await comparable(clusterId);
  let names = cleanNames(facts.names), reworded = 0;
  const avoid = src ? [...new Set([...confirmed, ...single].flatMap((f) => matches(f.fact, src.outlets, names).passages))].slice(0, 40) : [];
  const d = await writeStory(s.agent_model_write, cap, s.agent_brief.trim() || EDITOR_BRIEF, cats.map((c) => `${c.slug} (${c.name})`).join(", "), Number(s.agent_words),
    { releases: items.filter((i) => i.official && i.body), confirmed, single: useSingle ? single : [], disagreements: facts.disagreements, avoid });
  if (draftWords(d) < least) return leave(`${aiName(s)} could write only ${draftWords(d)} words from these reports.`);
  if (!d.headline) return leave(`${aiName(s)} wrote no headline.`);
  // Wording that runs too close to an outlet is put right before anyone sees the draft. If this fails, the copy check still blocks it.
  try {
    const at = 3 + d.key_points.length;
    if (src) {
      const r = await rewordClose([d.headline, d.headline_angle ?? "", d.dek, ...d.key_points, ...d.sections.flatMap((x) => [x.heading ?? "", ...x.paragraphs])], src, names, 1);
      [d.headline, d.headline_angle, d.dek] = r.texts; d.key_points = r.texts.slice(3, at);
      let n = at; for (const x of d.sections) { x.heading = r.texts[n++]; x.paragraphs = x.paragraphs.map(() => r.texts[n++]); }
      names = r.names; reworded = r.changed;
    }
  } catch { /* The draft is kept as it is. */ }
  const body = d.sections.map((x) => (x.heading?.trim() ? `<h2>${escapeHtml(x.heading.trim())}</h2>` : "") + x.paragraphs.map((p) => `<p>${escapeHtml(p.trim())}</p>`).join("")).join("");
  const angle = (d.headline_angle ?? "").trim().slice(0, 200);
  // The story is kept even when the fact check or the photo fails. Auto-publish then holds it.
  let unsupported: string[] = [], unchecked = false;
  try { unsupported = await checkStory(s.agent_model_facts, capFacts, { title: [d.headline, angle].filter(Boolean).join("\n"), dek: d.dek, body, key_points: d.key_points }, items); } catch { unchecked = true; }
  const photo = await findPhoto(s, { title: d.headline, dek: d.dek, text: d.sections.flatMap((x) => x.paragraphs).join("\n"), flags: facts.flags }, items, instead);
  const id = await createArticle({
    title: d.headline, dek: d.dek, body, key_points: d.key_points, category: cats.some((c) => c.slug === d.category) ? d.category : cats[0].slug, cover_id: photo.id,
    tags: d.tags, seo_title: d.seo_title, seo_description: d.seo_description, slug: d.slug,
    no_ads: facts.flags.some((x) => ["death", "sexual_violence", "communal", "self_harm"].includes(x)),
  }, { status: "review", origin: "ai", cluster_id: clusterId, checks: { names, headlines: [d.headline, angle, d.seo_title].filter(Boolean), flags: facts.flags, single: single.map((f) => f.fact), singleUsed: useSingle, disagreements: facts.disagreements, unsupported, unchecked }, user_id: userId });
  await run("update articles set photo_after=? where id=?", photo.failed ? now() + 3600e3 : DONE, id);
  await run("update clusters set status='drafted', article_id=?, note='' where id=?", id, clusterId);
  const { words } = await runChecks(id), outlets = new Set(items.map((i) => i.outlet)).size;
  const note = [`${words} words`, `${outlets} ${outlets === 1 ? "source" : "sources"}`, photo.note, reworded && `${reworded} close passages reworded`].filter(Boolean).join(", ");
  await audit(userId, "agent.draft", `article:${id}`, note);
  return { id, note };
}

/** The best stories that wait, best first. */
async function pickStories(s: Record<string, string>, log: string[]): Promise<Row[]> {
  const sql = qualifies(s), args = sql.includes("?1") ? [minOutlets(s)] : [];
  const rows = await all(`select c.id,c.title,c.outlets,${OFFICIAL} official from clusters c where c.status='new' and ${sql.replaceAll("?1", "?")} and exists(select 1 from items i where i.cluster_id=c.id and i.published_at>?) order by official desc, c.outlets desc, c.updated_at desc limit 80`, ...args, now() - windowOf(s));
  const most = Number(s.agent_drafts_per_run);
  if (rows.length <= 1) return rows.slice(0, most);
  let scores = new Map<number, number>();
  try { scores = await scoreStories(s.agent_model_facts, Number(s.agent_daily_calls_facts), rows as any); } catch (e) { log.push(`Stories were not ranked: ${(e as Error).message}`); }
  const rank = (r: Row) => (scores.get(r.id) ?? 5) + (r.official && s.agent_sources !== "any" ? 3 : 0) + Math.min(4, r.outlets) / 2;
  // Routine office releases are left: an editor can still draft them by hand. News that several outlets carry always counts.
  const good = rows.filter((r) => r.outlets >= minOutlets(s) || (scores.get(r.id) ?? 5) >= 4);
  if (good.length < rows.length) log.push(`${rows.length - good.length} routine releases were left.`);
  return good.sort((a, b) => rank(b) - rank(a)).slice(0, most);
}

interface Active { id: number; since: number; at: number; doing: string; left: number }
/** The run in progress. `at` is when its present step began. */
let active: Active | null = null;
export const agentNow = (): Active | null => (active && now() - active.at < LOST ? active : null);
export const agentRunning = () => !!agentNow();
/** Ends the run at once. The story being written at that moment is still kept, as a draft for review. */
export async function stopAgent(): Promise<boolean> {
  const a = agentNow();
  if (!a) return false;
  active = null;
  await run("update agent_runs set finished_at=?,log=trim(log||char(10)||?,char(10)) where id=?", now(), STOPPED, a.id);
  return true;
}
const STOPPED = "Stopped by an editor.";
/** Closes runs that died, for example because the site was updated in the middle of one. */
export async function closeLostRuns() {
  const a = agentNow();
  if (!a) active = null;
  await run("update agent_runs set finished_at=?,log=trim(log||char(10)||?,char(10)) where finished_at is null and id<>?", now(), "Cut off before it was done. The next run picks up what is left.", a?.id ?? 0);
}

/** Deletes what was collected from the sources once it is old enough, counted from when the source published it. Articles and drafts stay, with the names and links of their sources. */
async function flush() {
  const old = now() - Number((await settings()).agent_keep_hours) * 3600e3, past = "(fetched_at<? or (published_at>0 and published_at<?))", unused = `${past} and (cluster_id is null or cluster_id not in (select id from clusters where article_id is not null))`;
  if (!(await one(`select 1 from items where ${past} and page_status<>? limit 1`, old, old, CLEARED)) && !(await one(`select 1 from items where ${unused} limit 1`, old, old))) return;
  await run(`insert or ignore into seen(url,at) select url,? from items where ${unused}`, now(), old, old);
  await run(`delete from items where ${unused}`, old, old);
  await run(`update items set body='',summary='',images='[]',page_status=? where ${past} and page_status<>?`, CLEARED, old, old, CLEARED);
  await run("delete from clusters where article_id is null and not exists(select 1 from items where cluster_id=clusters.id)");
  await run("update clusters set outlets=(select count(distinct outlet) from items where cluster_id=clusters.id) where article_id is null and outlets<>(select count(distinct outlet) from items where cluster_id=clusters.id)");
  await run("delete from seen where at<?", now() - 30 * 864e5);
}
/** Runs every few minutes, but never while the agent is reading. */
export async function flushFetched() { if (!agentRunning() && !drafting()) await flush(); }

/**
 * One run, cut into steps. Cloudflare's free plan allows 50 requests to other sites in one go, and a run needs more,
 * so `startAgent` gives each step a go of its own. Resolves to false once the run has ended.
 */
async function begin(trigger: string): Promise<{ id: number; step: () => Promise<boolean> } | null> {
  if (agentRunning()) return null;
  // Taken before the first wait, so that two presses cannot start two runs.
  const me: Active = (active = { id: 0, since: now(), at: now(), doing: "Collecting news from the sources", left: 0 });
  const log: string[] = [], n = { fetched: 0, fresh: 0, drafted: 0, published: 0 };
  const { id } = await run("insert into agent_runs(started_at,trigger) values(?,?)", now(), trigger);
  me.id = id;
  const save = (end: number | null) => run("update agent_runs set finished_at=?,fetched=?,new_items=?,drafted=?,published=?,log=? where id=?", end, n.fetched, n.fresh, n.drafted, n.published, log.join("\n").slice(0, 8000), id);
  const s = await aiSettings(), windowMs = windowOf(s);

  const feeds = async (after = 0): Promise<void> => {
    const queue = await all("select * from feeds where enabled=1 and id>? order by id limit 12", after), last = queue.at(-1)?.id;
    await Promise.all([0, 1, 2, 3].map(async () => {
      for (let f: Row | undefined; (f = queue.shift()); ) {
        try { const r = await fetchFeed(f, windowMs); n.fetched++; n.fresh += r.added; }
        catch (e) { log.push(`${f.outlet}: ${(e as any).cause?.message || (e as Error).message}`); }
      }
    }));
    todo.push(last ? () => feeds(last) : () => releases(8));
  };
  const releases = async (left: number) => { if ((await readReleases(windowMs)) && left > 1) todo.push(() => releases(left - 1)); else todo.push(translate); };
  const translate = async () => {
    const english = (await all("select i.id,i.title,i.summary from items i join feeds f on f.id=i.feed_id where f.official=1 and i.body<>'' and i.cluster_id is null and i.published_at>? order by i.published_at desc limit 60", now() - windowMs)).filter((i) => !DEVANAGARI.test(i.title));
    try { if (english.length) for (const t of await hindiTitles(s.agent_model_facts, Number(s.agent_daily_calls_facts), english as any)) await run("update items set title=?,summary=? where id=?", t.title, t.summary, t.id); }
    catch (e) { log.push(`English releases kept their titles: ${(e as Error).message}`); }
    todo.push(choose);
  };
  const choose = async () => {
    me.doing = "Grouping reports and choosing stories";
    if (await clusterItems(windowMs)) {
      try { const joined = await mergeStories(s.agent_model_facts, Number(s.agent_daily_calls_facts), windowMs); if (joined) log.push(`${joined} ${joined === 1 ? "story" : "stories"} joined with another on the same event.`); }
      catch (e) { log.push(`Stories were grouped by their words only: ${(e as Error).message}`); }
    }
    const picks = await pickStories(s, log);
    if (!picks.length) {
      const c = (await one("select count(*) n, coalesce(sum(outlets>=?),0) shared, coalesce(sum(status='drafted'),0) drafted, coalesce(sum(status='thin'),0) thin from clusters where updated_at>?", minOutlets(s), now() - windowMs))!;
      log.push(`No new story qualifies yet. Of ${c.n} stories, ${c.shared} were reported by ${minOutlets(s)} or more outlets, ${c.drafted} already have a draft and ${c.thin} had too little in them.`);
    }
    picks.forEach((p, i) => todo.push(() => { me.doing = `Writing: ${p.title}`; me.left = picks.length - i - 1; return draft(p); }));
  };
  const draft = async (p: Row) => {
    try {
      const r = await draftCluster(p.id);
      if (!r.id) return void log.push(`Left: ${p.title}. ${r.reason}`);
      n.drafted++;
      // After a stop nothing more goes out by itself: the draft waits in Review.
      const auto = active === me ? await decide(r.id) : "";
      if (auto === "published") n.published++;
      log.push(`Drafted: ${p.title} (${[r.note, auto].filter(Boolean).join("; ")})`);
    } catch (e) {
      log.push(`${p.title}: ${(e as Error).message}`);
      if (e instanceof QuotaError) todo.length = 0;
    }
  };
  const tidy = async () => {
    if (!drafting()) await flush();
    await dropUnusedPhotos();
  };
  const todo: (() => Promise<unknown>)[] = [() => feeds()];
  return { id, step: async () => {
    if (active !== me) return false;
    me.at = now();
    try {
      await todo.shift()!();
      if (active === me && todo.length) { await save(null); return true; }
      if (active === me) await tidy();
    } catch (e) { log.push(`Stopped: ${(e as Error).message}`); }
    if (active === me) active = null; else log.push(STOPPED);
    await save(now());
    return false;
  } };
}

/** Runs the agent from start to end. */
export async function runAgent(trigger: string): Promise<number | null> {
  const r = await begin(trigger);
  while (r && (await r.step())) { /* The next step follows at once. */ }
  return r?.id ?? null;
}
/** Starts a run and returns at once. Each step then runs as its own background job. */
export async function startAgent(trigger: string): Promise<boolean> {
  const r = await begin(trigger);
  if (!r) return false;
  const next = async () => { if (await r.step()) background(next); };
  background(next);
  return true;
}
