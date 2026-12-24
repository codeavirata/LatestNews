import { all, audit, now, one, run, settings, type Row } from "../db.ts";
import { publish, runChecks, unpublish } from "../lib/content.ts";
import { fold, parseList, plain } from "../lib/text.ts";

/* Auto-publish: decides which AI drafts may go out without an editor, and when. Everything it does is listed under Admin > Auto-publish. */

/** These always wait for an editor. No setting changes that. */
export const ALWAYS_HELD = ["death", "minor", "sexual_violence", "communal", "self_harm"];
/** Subjects an admin may let through. */
export const MAY_HOLD = [["court", "Courts and police cases"], ["health_advice", "Health advice"], ["election", "Elections"]] as const;
/** A story this close to the government release reads like a copy of it. */
const RELEASE_COPY_PCT = 30;
const DAY = 864e5, IST = 5.5 * 3600e3;

type Settings = Record<string, string>;
export const paused = (s: Settings) => Number(s.autopublish_paused_until) > now();

/** Every reason this draft must wait for an editor. Empty means it may go out. */
export async function reasonsToHold(id: number, s: Settings): Promise<string[]> {
  const c = await runChecks(id), a = (await one("select a.title,a.dek,a.key_points,a.body,a.category,a.cover_id,a.created_at,(select max(i.published_at) from items i where i.cluster_id=a.cluster_id and i.fetched_at<=a.created_at) news_at,k.name cat from articles a join categories k on k.slug=a.category where a.id=?", id))!;
  const flags = c.flags ?? [], held = [...ALWAYS_HELD, ...parseList(s.autopublish_hold)].filter((f) => flags.includes(f));
  const text = fold(`${a.title} ${a.dek} ${plain(a.body)}`), blocked = s.autopublish_block_words.split(/[\n,]/).map((w) => w.trim()).filter((w) => w && text.includes(fold(w)));
  const why: string[] = [];
  if (held.length) why.push(`Sensitive subject: ${held.join(", ").replace(/_/g, " ")}`);
  if (blocked.length) why.push(`Contains a blocked word: ${blocked.join(", ")}`);
  if (!parseList(s.autopublish_categories).includes(a.category)) why.push(`Section not allowed: ${a.cat}`);
  if (!c.official && s.autopublish_source === "official") why.push("No government source");
  if (!c.official && (c.outlets ?? 0) < Number(s.autopublish_min_outlets)) why.push(`Only ${c.outlets ?? 0} outlets reported it`);
  if (c.tooClose) why.push("Wording too close to an outlet");
  if ((c.releaseOverlapPct ?? 0) >= RELEASE_COPY_PCT) why.push("Reads like a copy of the government release");
  if (c.numbers?.length) why.push(`Numbers found in no report: ${c.numbers.join(", ")}`);
  if (c.disagreements?.length) why.push("Reports disagree");
  if (c.unsupported?.length) why.push(`The fact check found ${c.unsupported.length} ${c.unsupported.length === 1 ? "problem" : "problems"}`);
  if (c.unchecked) why.push("The fact check did not run");
  if (s.autopublish_hold_single === "1" && c.singleUsed) why.push("Uses details that only one outlet reported");
  // Counted from the newest report that the article was made from.
  if (now() - (Number(a.news_at) || Number(a.created_at)) > Number(s.agent_keep_hours) * 3600e3) why.push(`The news is more than ${s.agent_keep_hours} hours old`);
  const missing = [!a.title.trim() && "headline", !a.dek.trim() && "subheadline", !parseList(a.key_points).length && "key numbers"].filter(Boolean);
  if (missing.length) why.push(`Missing: ${missing.join(", ")}`);
  if ((c.words ?? 0) < Number(s.autopublish_min_words)) why.push(`Too short: ${c.words ?? 0} words`);
  if (s.autopublish_photo === "1" && !a.cover_id) why.push("No photo of its own");
  return why;
}

/** The first moment that fits the delay, the gap after the last story, and the publishing hours in India. */
export function nextSlot(s: Settings, last: number, at = now()): number {
  let t = Math.max(at + Number(s.autopublish_delay_min) * 60e3, last ? last + Number(s.autopublish_gap_min) * 60e3 : 0);
  const from = Number(s.autopublish_from), to = Number(s.autopublish_to);
  if (from === to) return t; // All day.
  const local = t + IST, midnight = local - (local % DAY), hour = (local % DAY) / 3600e3;
  if (from < to ? hour >= from && hour < to : hour >= from || hour < to) return t;
  t = midnight + from * 3600e3 - IST;
  return hour >= from ? t + DAY : t;
}

const record = (id: number, state: string, reasons: string[] = [], at: number | null = null) =>
  run("insert into auto_decisions(article_id,state,reasons,publish_at,at) values(?,?,?,?,?) on conflict(article_id) do update set state=excluded.state,reasons=excluded.reasons,publish_at=excluded.publish_at,at=excluded.at", id, state, JSON.stringify(reasons), at, now());
/** Queued by auto-publish. If a person gives the article another time, it is theirs from then on. */
const QUEUED = "from articles a join auto_decisions d on d.article_id=a.id where a.status='scheduled' and d.state='queued' and d.publish_at=a.publish_at";
export const queuedCount = async () => Number((await one(`select count(*) n ${QUEUED}`))!.n);
export const publishedToday = async () => Number((await one("select count(*) n from audit where action='article.auto_publish' and created_at>?", now() - DAY))!.n);

/** Decides about one AI draft that waits for review. Returns a line for the log. */
export async function decide(id: number): Promise<string> {
  const s = await settings();
  if (s.autopublish !== "1") return "";
  const a = await one("select status,origin from articles where id=?", id);
  if (!a || a.status !== "review" || a.origin !== "ai") return "";
  const why = await reasonsToHold(id, s);
  if (paused(s)) why.push("Auto-publish is paused");
  if (await one("select 1 from editing where article_id=? and at>?", id, now() - 2 * 60e3)) why.push("Someone has it open");
  if (!why.length && (await publishedToday()) + (await queuedCount()) >= Number(s.autopublish_daily)) why.push("Daily limit reached");
  if (why.length) { await record(id, "held", why); return `waits for an editor: ${why.join("; ")}`; }
  if (s.autopublish_mode === "trial") { await record(id, "trial"); return "trial: would have been published"; }
  const last = Number((await one("select max(t) t from (select max(created_at) t from audit where action='article.auto_publish' union all select max(a.publish_at) " + QUEUED + ")"))?.t ?? 0);
  const at = nextSlot(s, last);
  if (at <= now()) {
    const blocked = await publish(id, null, "auto_publish");
    await record(id, blocked.length ? "held" : "published", blocked);
    return blocked.length ? `waits for an editor: ${blocked.join(" ")}` : "published";
  }
  await run("update articles set status='scheduled',publish_at=?,version=version+1 where id=? and status='review'", at, id);
  await record(id, "queued", [], at);
  await audit(null, "article.auto_queue", `article:${id}`);
  return `goes out ${new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}`;
}

/** Publishes what auto-publish queued, once its time has come. Runs before the scheduled articles of people. */
export async function publishQueued(): Promise<number> {
  const s = await settings();
  if (s.autopublish !== "1") { await emptyQueue("Auto-publish was switched off"); return 0; }
  if (paused(s)) return 0;
  let done = 0;
  for (const { id } of await all(`select a.id ${QUEUED} and a.publish_at<=? order by a.publish_at`, now())) {
    // Checked again: settings or the text may have changed while it waited.
    const why = await reasonsToHold(id, s), blocked = why.length ? why : await publish(id, null, "auto_publish");
    if (blocked.length) await toReview(id, blocked); else { await record(id, "published"); done++; }
  }
  return done;
}
/** Articles in the queue, which the ordinary scheduler must leave alone. */
export const inQueue = async () => new Set((await all(`select a.id ${QUEUED}`)).map((r) => Number(r.id)));

async function toReview(id: number, why: string[], state = "held") {
  await run("update articles set status='review',publish_at=null,version=version+1 where id=? and status='scheduled'", id);
  await record(id, state, why);
}
export async function emptyQueue(why: string, state = "held"): Promise<number> {
  const rows = await all(`select a.id ${QUEUED}`);
  for (const r of rows) await toReview(r.id, [why], state);
  return rows.length;
}

/** Goes through the AI drafts of the last two days again, for example after a setting changed. Drafts an admin stopped stay stopped. */
export async function decideAgain(): Promise<{ seen: number; passed: number }> {
  const rows = await all("select a.id from articles a left join auto_decisions d on d.article_id=a.id where a.status='review' and a.origin='ai' and a.cluster_id is not null and a.created_at>? and coalesce(d.state,'')<>'stopped' order by a.created_at desc limit 40", now() - 2 * DAY);
  let passed = 0;
  for (const r of rows) if (!/^(waits|$)/.test(await decide(r.id))) passed++;
  return { seen: rows.length, passed };
}

/** What an admin can do with one article from the list. Returns what went wrong, or nothing. */
export async function act(id: number, what: string, userId: number): Promise<string[]> {
  const a = await one("select status,origin from articles where id=?", id);
  if (!a || a.origin !== "ai") return ["That article was not made by the agent, or no longer exists."];
  if (what === "publish") {
    if (!["review", "scheduled"].includes(a.status)) return ["Only a waiting article can be published."];
    const why = await publish(id, userId); if (!why.length) await record(id, "by_person"); return why;
  }
  if (what === "stop") {
    if (!["review", "scheduled"].includes(a.status)) return ["Only a waiting article can be stopped."];
    await toReview(id, ["Stopped by an admin"], "stopped"); await audit(userId, "article.auto_stop", `article:${id}`); return [];
  }
  if (what === "allow") { await run("delete from auto_decisions where article_id=? and state='stopped'", id); await decide(id); return []; }
  if (what === "unpublish") { await unpublish(id, userId); await record(id, "pulled", ["Taken down by an admin"]); return []; }
  return ["Unknown action."];
}

/** Takes down everything auto-publish put out in the last hours. */
export async function takeDown(hours: number, userId: number): Promise<number> {
  const rows: Row[] = await all("select a.id from articles a join auto_decisions d on d.article_id=a.id where a.status='published' and d.state='published' and d.at>?", now() - hours * 3600e3);
  for (const r of rows) await act(r.id, "unpublish", userId);
  return rows.length;
}
