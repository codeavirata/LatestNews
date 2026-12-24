import { Hono, type Context } from "hono";
import { act, ALWAYS_HELD, decideAgain, emptyQueue, MAY_HOLD, paused, publishedToday, queuedCount, takeDown } from "../agent/auto.ts";
import { all, audit, categories, one, setSetting, settings, type Row } from "../db.ts";
import { requireRole } from "../lib/auth.ts";
import { parseList } from "../lib/text.ts";
import type { Env } from "../types.ts";
import { Desk, Field, Toggle, when } from "../views/admin-layout.tsx";
import { Area, Pick } from "../views/form.tsx";
import { page } from "../views/render.ts";
import { body, go, notes, num } from "./helpers.ts";

const HOME = "/admin/autopublish";
export const autopublish = new Hono<Env>();
autopublish.use(HOME, requireRole("admin"));
autopublish.use(`${HOME}/*`, requireRole("admin"));
const me = (c: Context<Env>) => c.get("user")!;

const FIELDS: [string, string, number, number, string?][] = [
  ["autopublish_daily", "Most in 24 hours", 1, 100], ["autopublish_gap_min", "Minutes between two stories", 0, 720],
  ["autopublish_delay_min", "Minutes to wait before a story goes out", 0, 720, "Time for you to stop it. 0 publishes at once."],
  ["autopublish_min_outlets", "Outlets needed when there is no government source", 3, 10], ["autopublish_min_words", "Fewest words", 100, 1500],
];
const SWITCHES = ["autopublish_photo", "autopublish_hold_single"];
const hours = Array.from({ length: 24 }, (_, h): [number, string] => [h, `${String(h).padStart(2, "0")}:00`]);
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** What the list says about an article now: a person may have acted on it since auto-publish decided. */
function state(r: Row): string {
  if (r.status === "published") return r.state === "published" ? "Published by itself" : "Published by a person";
  if (r.state === "queued" && r.status === "scheduled" && r.publish_at === r.planned) return `Goes out ${when(r.publish_at)}`;
  if (r.status === "scheduled") return `Scheduled by a person, ${when(r.publish_at)}`;
  if (r.status === "archived") return "Taken down";
  return r.state === "trial" ? "Trial: would go out" : r.state === "stopped" ? "Stopped" : "Waits for an editor";
}

autopublish.get(HOME, async (c) => {
  const s = await settings(), on = s.autopublish === "1", resting = paused(s), trial = s.autopublish_mode === "trial";
  const cats = await categories(), allowed = parseList(s.autopublish_categories), hold = parseList(s.autopublish_hold);
  const rows = await all("select a.id,a.title,a.slug,a.status,a.publish_at,d.state,d.reasons,d.publish_at planned,d.at from auto_decisions d join articles a on a.id=d.article_id order by d.at desc limit 60");
  const queue = rows.filter((r) => state(r).startsWith("Goes out")).sort((a, b) => a.publish_at - b.publish_at), rest = rows.filter((r) => !queue.includes(r));
  const official = await one("select 1 from feeds where official=1 and enabled=1");
  const waiting = await queuedCount(), today = await publishedToday();
  const Do = ({ id, acts }: { id: number; acts: [string, string][] }) => <form className="inline" method="post" action={`${HOME}/article/${id}`}>{acts.map(([v, l]) => <button key={v} className={`quiet${v === "stop" || v === "unpublish" ? " danger" : ""}`} name="do" value={v}>{l}</button>)}</form>;
  const actsFor = (r: Row): [string, string][] => r.status === "published" ? [["unpublish", "Take down"]] : r.status === "review" ? [["publish", "Publish now"], r.state === "stopped" ? ["allow", "Let it try again"] : ["stop", "Keep back"]] : [];
  return page(c, <Desk title="Auto-publish" path={HOME} user={me(c)} {...notes(c)}>
      <form className="card" method="post" action={`${HOME}/do`}>
        <h2>{!on ? "Off" : resting ? `Paused until ${when(Number(s.autopublish_paused_until))}` : trial ? "Trial run" : "On"}</h2>
        <p>{!on ? "Every AI draft waits for an editor." : resting ? "Nothing goes out by itself until then. Queued stories wait." : trial ? "Drafts are judged and listed below, but nothing is published." : "Drafts that pass every check below go out by themselves."} {on && `${count(today, "story", "stories")} published in the last 24 hours, ${num(waiting)} queued, limit ${s.autopublish_daily}.`}</p>
        {on && !allowed.length && <p className="warn">No section is allowed yet, so nothing can go out. Choose sections below and save.</p>}
        {on && s.autopublish_source === "official" && !official && <p className="warn">Only stories with a government source may go out, but every government feed is paused. Resume the feeds under <a href="/admin/agent">News agent</a>, or also allow stories that enough outlets share.</p>}
        {on && s.agent_enabled !== "1" && <p className="warn">The news agent is not on a schedule, so new drafts come only when you press Run now. <a href="/admin/agent">Turn the schedule on</a></p>}
        <div className="acts">
          {!on && <><button name="do" value="on">Turn on</button><button className="quiet" name="do" value="trial">Start a trial run</button></>}
          {on && <>{trial ? <button name="do" value="live">End the trial and publish for real</button> : <button className="quiet" name="do" value="trial">Switch to a trial run</button>}
            {resting ? <button name="do" value="resume">Resume now</button> : [1, 6, 24].map((h) => <button key={h} className="quiet" name="do" value={`pause-${h}`}>Pause {count(h, "hour")}</button>)}
            <button className="quiet" name="do" value="again">Check waiting drafts again</button><button className="quiet danger" name="do" value="off">Turn off</button></>}
        </div>
      </form>

      <nav className="tabs jump" aria-label="On this page"><a href="#queue">Queue</a><a href="#rules">Rules</a><a href="#decisions">What it decided</a><a href="#down">Take stories down</a></nav>
      <h2 id="queue">Queue</h2>
      {queue.length ? <><div className="scroll"><table><thead><tr><th>Story</th><th>Goes out</th><th></th></tr></thead><tbody>{queue.map((r) => <tr key={r.id}><td lang="hi"><a href={`/workspace/edit/${r.id}`}>{r.title}</a></td><td className="nowrap" data-l="Goes out">{when(r.publish_at)}</td><td><Do id={r.id} acts={[["publish", "Publish now"], ["stop", "Stop"]]} /></td></tr>)}</tbody></table></div>
        <form method="post" action={`${HOME}/do`}><button className="quiet danger" name="do" value="empty">Stop all queued stories</button></form></> : <p>Nothing is queued.</p>}

      <h2 id="rules">Rules</h2>
      <form className="card" method="post" action={HOME}>
        <p className="msg">Google does not allow ads on automatically generated content that nobody reviews, so this can cost the site its ads and its place in search. Start with a trial run, a few sections and a low daily limit.</p>
        <Pick label="Which stories may go out" name="autopublish_source" value={s.autopublish_source} options={[["official", "Only stories with a government source"], ["any", "Also stories that enough outlets share"]]} />
        <div className="cols">{FIELDS.map(([k, l, min, max, hint]) => <Field key={k} label={l} name={k} type="number" min={min} max={max} value={s[k]} hint={hint} required />)}</div>
        <div className="cols"><Pick label="Publish from (Indian time)" name="autopublish_from" value={s.autopublish_from} options={hours} /><Pick label="Publish until" name="autopublish_to" value={s.autopublish_to} options={hours} /></div>
        <p className="soft">Set both to the same hour to publish all day.</p>
        <fieldset><legend>Sections where it is allowed</legend><div className="checks">{cats.map((k) => <label key={k.slug} className="toggle"><input type="checkbox" name="autopublish_categories" value={k.slug} defaultChecked={allowed.includes(k.slug)} /><span lang="hi">{k.name}</span></label>)}</div></fieldset>
        <fieldset><legend>Subjects that wait for an editor</legend><div className="checks">{MAY_HOLD.map(([k, l]) => <label key={k} className="toggle"><input type="checkbox" name="autopublish_hold" value={k} defaultChecked={hold.includes(k)} /><span>{l}</span></label>)}</div>
          <p className="soft">These always wait: {ALWAYS_HELD.join(", ").replace(/_/g, " ")}.</p></fieldset>
        <Area label="Words that hold a story back" name="autopublish_block_words" value={s.autopublish_block_words} rows={3} description="One on each line, or with commas between them." />
        <Toggle label="Hold stories without a photo of their own" name="autopublish_photo" on={s.autopublish_photo === "1"} hint="When off, they go out with a section photo." />
        <Toggle label="Hold stories that use details from only one outlet" name="autopublish_hold_single" on={s.autopublish_hold_single === "1"} />
        <p className="soft">A story also always waits when the fact check finds a problem, reports disagree, a number is in no report, the wording is too close to a source, or someone has it open.</p>
        <button>Save rules</button>
      </form>

      <h2 id="decisions">What it decided</h2>
      {rest.length ? <div className="scroll"><table><thead><tr><th>Story</th><th>Result</th><th>Decided</th><th></th></tr></thead><tbody>{rest.map((r) => <tr key={r.id}><td lang="hi"><a href={`/workspace/edit/${r.id}`}>{r.title}</a></td>
        <td>{state(r)}{r.status === "review" && parseList(r.reasons).map((x) => <span key={x} className="soft" style={{ display: "block" }}>{x}</span>)}</td><td className="nowrap" data-l="Decided">{when(r.at)}</td><td><Do id={r.id} acts={actsFor(r)} /></td></tr>)}</tbody></table></div> : <p>No decisions yet. They appear here once auto-publish or a trial run is on and the agent has made drafts.</p>}
      <form className="card" method="post" action={`${HOME}/do`}><h2 id="down">Take stories down</h2><p>Unpublishes what auto-publish put out by itself. Stories that a person published stay up. The articles are kept and can be published again.</p>
        <div className="acts">{[1, 6, 24].map((h) => <button key={h} className="quiet danger" name="do" value={`down-${h}`}>Last {count(h, "hour")}</button>)}</div></form>
    </Desk>);
});

autopublish.post(HOME, async (c) => {
  const b = await body(c), before = { ...(await settings()) }, changed: string[] = [], next: Record<string, string> = {};
  for (const [k, l, min, max] of FIELDS) {
    const v = Number(b.get(k)); if (!b.get(k) || !Number.isInteger(v) || v < min || v > max) return go(c, HOME, "", `"${l}" must be between ${min} and ${max}.`);
    next[k] = String(v);
  }
  for (const k of ["autopublish_from", "autopublish_to"]) { const v = Number(b.get(k)); if (!b.get(k) || !Number.isInteger(v) || v < 0 || v > 23) return go(c, HOME, "", "Choose the publishing hours."); next[k] = String(v); }
  for (const k of SWITCHES) next[k] = b.has(k) ? "1" : "0";
  next.autopublish_source = b.get("autopublish_source") === "any" ? "any" : "official";
  next.autopublish_block_words = b.get("autopublish_block_words", 3000).replace(/\r\n/g, "\n");
  const slugs = (await categories()).map((x) => x.slug);
  next.autopublish_categories = JSON.stringify(b.list("autopublish_categories").filter((x) => slugs.includes(x)));
  next.autopublish_hold = JSON.stringify(b.list("autopublish_hold").filter((x) => MAY_HOLD.some(([k]) => k === x)));
  for (const [k, v] of Object.entries(next)) if (before[k] !== v) { await setSetting(k, v); changed.push(`${k}: ${before[k]} → ${v}`); }
  if (changed.length) await audit(me(c).id, "settings.autopublish", "", changed.join("; ").slice(0, 2000));
  return go(c, HOME, "Rules saved. They also apply to stories already in the queue.");
});

autopublish.post(`${HOME}/do`, async (c) => {
  const [what, n] = (await body(c)).get("do").split("-"), h = Number(n), u = me(c);
  if ((what === "pause" || what === "down") && ![1, 6, 24].includes(h)) return go(c, HOME);
  let said = "";
  if (what === "on" || what === "live") { await setSetting("autopublish_mode", "live"); await setSetting("autopublish_paused_until", "0"); await setSetting("autopublish", "1"); said = "Auto-publish is on."; }
  else if (what === "trial") { await setSetting("autopublish_mode", "trial"); await setSetting("autopublish", "1"); const k = await emptyQueue("A trial run started"); said = `Trial run started. Nothing will be published.${k ? ` ${count(k, "queued draft")} went back to review.` : ""}`; }
  else if (what === "off") { await setSetting("autopublish", "0"); const k = await emptyQueue("Auto-publish was switched off"); said = `Auto-publish is off.${k ? ` ${count(k, "queued draft")} went back to review.` : ""}`; }
  else if (what === "pause") { await setSetting("autopublish_paused_until", String(Date.now() + h * 3600e3)); said = `Paused for ${count(h, "hour")}.`; }
  else if (what === "resume") { await setSetting("autopublish_paused_until", "0"); said = "Auto-publish is running again."; }
  else if (what === "empty") said = `${count(await emptyQueue("Stopped by an admin", "stopped"), "draft")} went back to review.`;
  else if (what === "again") { const r = await decideAgain(); said = `${count(r.seen, "draft")} checked, ${num(r.passed)} passed.`; }
  else if (what === "down") said = `${count(await takeDown(h, u.id), "article")} taken down.`;
  else return go(c, HOME);
  await audit(u.id, `autopublish.${what}`, "", n ? `${n} hours` : "");
  return go(c, HOME, said);
});

autopublish.post(`${HOME}/article/:id`, async (c) => {
  const what = (await body(c)).get("do"), why = await act(Number(c.req.param("id")) || 0, what, me(c).id);
  return why.length ? go(c, HOME, "", why.join(" ")) : go(c, HOME, ({ publish: "Published.", stop: "The story stays back until someone publishes it.", allow: "Checked again. See the result below.", unpublish: "Taken down." } as Record<string, string>)[what]);
});
