import type { ReactNode } from "react";
import { Hono } from "hono";
import { agentRunning } from "../agent/run.ts";
import { hasAi, inUse } from "../agent/ai.ts";
import { all, audit, categories, now, one, run, setSetting, settings, type Row } from "../db.ts";
import type { Env } from "../types.ts";
import { atLeast, requireRole } from "../lib/auth.ts";
import { breaking, createArticle, listPublished, pinned, reindex, setPinned } from "../lib/content.ts";
import { emailReady } from "../lib/email.ts";
import { dayKey, parseList } from "../lib/text.ts";
import { brief, DeleteLink, Desk, Field, STATUS, Status, when } from "../views/admin-layout.tsx";
import { dayLabel, ReadsChart, readsPerDay } from "../views/chart.tsx";
import { DayLine, dayStart } from "../views/dayline.tsx";
import { Icon, type IconName } from "../views/icons.tsx";
import { Pick } from "../views/form.tsx";
import { page } from "../views/render.ts";
import { body, go, notes, num } from "./helpers.ts";

export const newsroom = new Hono<Env>();
newsroom.use("/workspace", requireRole("writer"));
newsroom.use("/workspace/planner/*", requireRole("writer"));
for (const p of ["home", "tags"]) { newsroom.use(`/workspace/${p}`, requireRole("editor")); newsroom.use(`/workspace/${p}/*`, requireRole("editor")); }

const count = async (sql: string, ...a: any[]) => Number((await one(`select count(*) n ${sql}`, ...a))!.n);
const many = (n: number, one: string, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;

/* ---------- dashboard ---------- */
const Part = ({ title, href, more = "See all", children }: { title: string; href?: string; more?: string; children: ReactNode }) => <section className="part"><header><h2>{title}</h2>{href && <a href={href}>{more}</a>}</header>{children}</section>;
const Lines = ({ rows, empty }: { rows: { id: number; title: string; side: ReactNode; href?: string; drop?: boolean }[]; empty: string }) => rows.length ? <ul className="plain lines">{rows.map((r) => <li key={r.id}><a lang="hi" href={r.href ?? `/workspace/edit/${r.id}`}>{r.title || "(No headline)"}</a><span className="soft">{r.side}</span>{r.drop && <DeleteLink id={r.id} title={r.title} back="/workspace" />}</li>)}</ul> : <p className="soft">{empty}</p>;
/** What people did, in words. */
const DID: Record<string, string> = { "article.publish": "published", "article.publish_anyway": "published, without rewording,", "article.unpublish": "unpublished", "article.schedule": "scheduled", "article.submit": "sent for review", "article.changes": "asked for changes to", "article.update_live": "updated", "article.correction": "corrected", "article.delete": "deleted", "article.copy": "copied", "article.restore": "restored an older version of", "article.move": "moved", "article.no_ads": "turned ads off on", "article.reword": "reworded passages in", "article.add_samples": "added the sample articles", "article.delete_samples": "deleted the sample articles", "agent.draft": "drafted" };

/** What is left before the site can open to the public. */
async function setup(): Promise<{ label: string; done: boolean; href: string; how: string }[]> {
  const s = await settings(), samples = await count("from articles where is_sample=1"), real = await count("from articles where is_sample=0 and status='published'");
  return [
    { label: "Add an AI key", done: hasAi(), href: "/admin/agent", how: "ANTHROPIC_API_KEY or GEMINI_API_KEY, on the server" },
    { label: "Set up email", done: emailReady(), href: "/admin/email", how: "SMTP_URL and MAIL_FROM, on the server. Readers cannot sign up without it." },
    { label: "Name the publisher and a contact email", done: !!s.publisher_name && !!s.contact_email, href: "/admin/settings", how: "In Settings" },
    { label: "Name a grievance officer", done: !!s.grievance_name && !!s.grievance_email, href: "/admin/settings", how: "In Settings" },
    { label: "Publish the first article", done: real > 0, href: "/workspace/articles", how: "Write one, or review an AI draft" },
    { label: "Delete the sample articles", done: !samples, href: "/admin/settings", how: "In Settings" },
    { label: "Let search engines in", done: s.noindex !== "1", href: "/admin/settings", how: "In Settings, turn off “Keep the site out of search engines”" },
  ];
}
type Todo = { text: string; why: string; act: string; href: string };
/** Things that went wrong or wait for a decision, each with the one button that deals with it. Empty when all is well. */
async function attention(u: Row): Promise<Todo[]> {
  const out: Todo[] = [], s = await settings(), day = now() - 864e5;
  const add = (n: number, text: (n: number) => string, why: string, act: string, href: string) => { if (n) out.push({ text: text(n), why, act, href }); };
  add(await count("from articles where status='review' and review_note like 'Scheduled publish stopped%'"), (n) => `${many(n, "scheduled article")} did not go live`, "Something was missing at the planned time. The note on the article says what.", "Open review", "/workspace/articles?status=review");
  add(await count("from articles where status='review' and json_extract(checks,'$.tooClose')=1"), (n) => `${many(n, "draft")} too close to a source`, "Matching passages must be reworded before it can be published.", "Reword", "/workspace/articles?status=review");
  add(await count("from assignments where done=0 and due_day<>'' and due_day<?", dayKey()), (n) => `${many(n, "assignment")} past the due date`, "Give it a new writer, or mark it done.", "Open planner", "/workspace/planner");
  add(await count("from articles where status='published' and is_sample=0 and cover_id is null"), (n) => `${many(n, "live article")} without a cover image`, "Readers see the story without a photo until it has one.", "Add photos", "/workspace/articles?status=published&needs=cover");
  if (atLeast(u, "admin")) {
    add(await count("from messages where handled=0"), (n) => `${many(n, "reader message")} to answer`, "Sent through the contact page.", "Read messages", "/admin/messages");
    add(await count("from feeds where enabled=1 and last_error<>''"), (n) => `${many(n, "news outlet")} could not be read`, "The news agent works on with the others.", "See which", "/admin/agent");
    add(await count("from outbox where status='failed' and created_at>?", day), (n) => `${many(n, "email")} failed to send`, "In the last 24 hours.", "See why", "/admin/email");
    const last = await one("select started_at from agent_runs order by id desc limit 1");
    if (s.agent_enabled === "1" && (!last || now() - last.started_at > Number(s.agent_interval_min) * 60e3 * 3)) out.push({ text: "The news agent has not run on time", why: "Start it by hand to see if it works.", act: "Open", href: "/admin/agent" });
  }
  return out;
}
const Todos = ({ rows }: { rows: Todo[] }) => <ul className="plain todo">{rows.map((t) => <li key={t.text}><div><b>{t.text}</b><span className="soft">{t.why}</span></div><a className="button quiet" href={t.href} aria-label={`${t.act}: ${t.text}`}>{t.act}</a></li>)}</ul>;
const Pic = ({ id }: { id: number | null }) => <span className="pic">{id ? <img src={`/media/${id}`} alt="" width="84" height="56" loading="lazy" /> : <span className="soft">No photo</span>}</span>;
/** One main job: a form when it starts something at once, a link when it opens a page. */
const Job = ({ icon, name, about, to, post }: { icon: IconName; name: string; about: string; to: string; post?: boolean }) => {
  const inner = <><Icon name={icon} /><span><b>{name}</b><span className="soft">{about}</span></span></>;
  return post ? <form method="post" action={to}><button className="job">{inner}</button></form> : <a className="job" href={to}>{inner}</a>;
};

newsroom.get("/workspace", async (c) => {
  // The article list lived here before, so its old links still work.
  const old = new URL(c.req.url).search;
  if (/[?&](status|q)=/.test(old)) return c.redirect(`/workspace/articles${old}`);
  const u = c.get("user")!, editor = atLeast(u, "editor"), admin = atLeast(u, "admin"), today = dayKey(), from = dayStart();
  const mine = await all("select id,title,status,updated_at from articles where author_id=? and origin='human' and status in ('draft','changes','review') order by status='changes' desc, updated_at desc limit 6", u.id);
  const jobs = await all("select * from assignments where done=0 and assignee_id=? order by due_day='', due_day limit 6", u.id);
  const top = await all(`select a.id,a.title,a.slug,sum(v.count) n from views v join articles a on a.id=v.article_id where v.day>=? and a.status='published' ${editor ? "" : `and a.author_id=${Number(u.id)}`} group by a.id order by n desc limit 6`, editor ? today : dayKey(now() - 6 * 864e5));
  const date = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" });
  const own = [
    ...jobs.map((j) => ({ id: -j.id, title: j.title, href: j.article_id ? `/workspace/edit/${j.article_id}` : "/workspace/planner", side: j.due_day ? `Due ${dayLabel(j.due_day)}` : "Assigned to you" })),
    ...mine.filter((a) => !jobs.some((j) => j.article_id === a.id)).map((a) => ({ id: a.id, title: a.title, side: <Status of={a.status} />, drop: editor || a.status === "draft" })),
  ];
  const work = <Part title={editor ? "Your own articles" : "Your work"} href="/workspace/articles?by=me"><Lines empty="You have no open articles or assignments. Press Write an article to start one." rows={own} /></Part>;
  const read = <Part title={editor ? "Most read today" : "Your most read, last 7 days"} href={admin ? "/admin/analytics" : undefined} more="Analytics"><Lines empty="No reads counted yet." rows={top.map((a) => ({ id: a.id, title: a.title, href: `/news/${a.slug}`, side: num(a.n) }))} /></Part>;
  const write = <Job icon="pen" name="Write an article" about="Opens a blank page" to="/workspace/new" post />;
  if (!editor) {
    const n = Object.fromEntries((await all("select status,count(*) n from articles where author_id=? group by status", u.id)).map((r) => [r.status, r.n]));
    return page(c, <Desk title="Command center" path="/workspace" user={u} actions={<span className="soft">{date}</span>} {...notes(c)}>
      <div className="jobs">{write}<Job icon="list" name="See the plan" about="Who writes what, and when" to="/workspace/planner" /><Job icon="image" name="Add photos" about="Upload pictures to use later" to="/workspace/media" /></div>
      <div className="split"><div className="sheet">{work}</div><div className="sheet">
        <Part title="All your articles"><ul className="plain lines">{["draft", "review", "changes", "scheduled", "published"].map((k) => <li key={k}><a href={`/workspace/articles?by=me&status=${k}`}>{STATUS[k]}</a><span className="soft">{num(n[k])}</span></li>)}</ul></Part>{read}</div></div>
    </Desk>);
  }
  const s = await settings(), waiting = await count("from articles where status='review'"), out = await count("from articles where status='published' and is_sample=0 and published_at>=?", from);
  const review = await all("select a.id,a.title,a.origin,a.updated_at,a.checks,a.cover_id,u.name,k.name cat from articles a join categories k on k.slug=a.category left join users u on u.id=a.author_id where a.status='review' order by a.updated_at desc limit 5");
  const next = await one("select id,title,publish_at from articles where status='scheduled' order by publish_at limit 1");
  const lead = (await listPublished("a.featured=1", [], 1))[0] ?? (await listPublished("1=1", [], 1))[0];
  const data = await readsPerDay(14), todo = await attention(u), flash = await breaking(), run = admin ? await one("select * from agent_runs order by id desc limit 1") : null;
  const steps = admin ? await setup() : [], left = steps.filter((x) => !x.done);
  const log = await all("select x.*,u.name,a.title from audit x left join users u on u.id=x.user_id left join articles a on x.target='article:'||a.id where x.action like 'article.%' or x.action='agent.draft' order by x.id desc limit 8");
  const auto = s.autopublish !== "1" ? ["Off", "You publish every story yourself."] : Number(s.autopublish_paused_until) > now() ? ["Paused", `Until ${brief(Number(s.autopublish_paused_until))}.`] : s.autopublish_mode === "trial" ? ["Trial", "It judges stories, but publishes nothing."] : ["On", `Up to ${s.autopublish_daily} stories a day go out by themselves.`];
  const busy = agentRunning();
  return page(c, <Desk title="Command center" path="/workspace" user={u} actions={<span className="soft">{date}</span>} {...notes(c)}>
      <div className="jobs">
        {write}
        {admin && (busy ? <Job icon="spark" name="AI is at work" about="See what it is doing" to="/admin/agent" /> : <Job icon="spark" name="Get stories from AI" about="Reads the news and writes drafts" to="/admin/agent/run" post />)}
        <Job icon="bell" name={flash ? "Change breaking news" : "Show breaking news"} about={flash ? "A line is on the site now" : "A red line on every page"} to="/workspace/home" />
        <Job icon="home" name="Choose top stories" about="What readers see first" to="/workspace/home#top" />
      </div>
      <div className="split">
        <div className="sheet">
          <Part title={waiting ? `${many(waiting, "story", "stories")} waiting for your yes` : "Nothing waits for review"} href={waiting > review.length ? "/workspace/articles?status=review" : undefined} more={`See all ${num(waiting)}`}>
            {review.length ? <ul className="plain queue">{review.map((a) => { const close = JSON.parse(a.checks || "{}").tooClose; return <li key={a.id}><Pic id={a.cover_id} /><div><a lang="hi" href={`/workspace/edit/${a.id}`}>{a.title || "(No headline)"}</a><span className="soft"><span lang="hi">{a.cat}</span>, {a.origin === "ai" ? "written by AI" : `by ${a.name ?? "the news desk"}`}, {brief(a.updated_at)}</span>{close && <span className="bad">Too close to a source. Reword it first.</span>}</div><a className="button quiet" href={`/workspace/edit/${a.id}`} aria-label={`Read: ${a.title || "article without a headline"}`}>Read</a></li>; })}</ul>
              : <p className="soft">Stories from your writers and from the AI appear here. You read them and press Publish.</p>}</Part>
          {todo.length > 0 && <Part title="Needs fixing"><Todos rows={todo} /></Part>}
          {own.length > 0 && work}
          {left.length > 0 && <Part title={`Finish the setup, ${left.length} left`}><ul className="plain steps">{left.map((x) => <li key={x.label}><a href={x.href}>{x.label}</a><span className="soft">{x.how}</span></li>)}</ul></Part>}
        </div>
        <div className="sheet">
          <Part title="On the site now" href="/" more="View site">
            {lead ? <a className="onair" href={`/news/${lead.slug}`} lang="hi">{lead.cover_id ? <img src={`/media/${lead.cover_id}`} alt="" /> : null}<b>{lead.title}</b></a> : <p className="soft">No article is live yet.</p>}
            <dl className="facts"><div><dt>Published today</dt><dd>{num(out)}</dd></div><div><dt>Page reads today</dt><dd>{num(data.at(-1)!.n)} <span className="soft">({num(data.at(-2)!.n)} yesterday)</span></dd></div>
              <div><dt>Next to go out</dt><dd>{next ? <><a lang="hi" href={`/workspace/edit/${next.id}`}>{next.title || "(No headline)"}</a> <span className="soft">{brief(next.publish_at)}</span></> : "Nothing scheduled"}</dd></div>
              <div><dt>Breaking news</dt><dd>{flash ? <><span lang="hi">{flash.text}</span> <span className="soft">until {brief(Number(s.breaking_until))}</span></> : "Not showing"}</dd></div></dl></Part>
          {admin && <Part title="AI">
            <ul className="plain runs">
              <li><div><b>News agent</b> <span className={s.agent_enabled === "1" ? "on" : "off"}>{s.agent_enabled === "1" ? "On" : "Off"}</span><span className="soft">{s.agent_enabled === "1" ? `Looks for news every ${s.agent_interval_min} minutes.` : "Works only when you ask it to."} {run ? `Last time: ${brief(run.started_at)}, ${many(run.drafted, "draft")}.` : ""}</span></div><a href="/admin/agent" aria-label="Change the news agent">Change</a></li>
              <li><div><b>Auto-publish</b> <span className={auto[0] === "Off" ? "off" : "on"}>{auto[0]}</span><span className="soft">{auto[1]}</span></div><a href="/admin/autopublish" aria-label="Change auto-publish">Change</a></li>
              <li><div><b>AI model</b><span className="soft">{hasAi() ? `${inUse(s).name} writes the drafts.` : "No AI has a key yet, so none can write."}</span></div><a href="/admin/agent#model" aria-label="Change the AI model">Change</a></li>
            </ul></Part>}
        </div>
      </div>
      <div className="halves"><section className="sheet"><Part title="Page reads, last 14 days" href={admin ? "/admin/analytics" : undefined} more="Analytics"><ReadsChart data={data} /></Part></section><section className="sheet">{read}</section></div>
      <details className="sheet fold"><summary>Latest activity</summary>{log.length ? <ul className="plain lines">{log.map((r) => <li key={r.id}><p><b>{r.name ?? (r.action === "agent.draft" ? "News agent" : "The schedule")}</b> {DID[r.action] ?? r.action.replace(/^article\./, "").replace(/_/g, " ")} <span lang="hi">{r.title ? <a href={`/workspace/edit/${r.target.slice(8)}`}>{r.title}</a> : r.action === "article.delete" ? r.detail || "(No headline)" : r.target ? <span lang="en">an article that is now deleted</span> : null}</span></p><span className="soft">{brief(r.created_at)}</span></li>)}</ul> : <p className="soft">Nothing has happened yet.</p>}{admin && <p><a href="/admin/audit">Open the audit log</a></p>}</details>
    </Desk>);
});

/* ---------- home page and breaking news ---------- */
const HOURS = [1, 2, 4, 8, 24];
newsroom.get("/workspace/home", async (c) => {
  const s = await settings(), ids = await pinned(), on = await breaking(), q = (c.req.query("q") ?? "").trim();
  const recent = await listPublished("(?='' or instr(lower(a.title),lower(?))>0)", [q, q], 30), by = new Map((await listPublished("a.featured>0", [], 20)).map((a) => [a.id, a]));
  const places = ids.map((id) => by.get(id)!).filter(Boolean), about = Number(s.breaking_article);
  const linked = about && !recent.some((a) => a.id === about) ? await listPublished("a.id=?", [about], 1) : [];
  return page(c, <Desk title="Home page" path="/workspace/home" user={c.get("user")!} {...notes(c)}>
      <form className="card" method="post" action="/workspace/home/breaking"><h2>Breaking news line</h2>
        <p className="soft">{on ? `On every page until ${when(Number(s.breaking_until))}.` : "Not showing. A red line at the top of every page, which goes away by itself."} Readers see a change within a minute.</p>
        <Field label="Text" name="text" value={on?.text} maxLength={140} required lang="hi" />
        <div className="cols"><Pick label="Opens this article" name="article" lang="hi" value={on ? s.breaking_article : ""} options={[["", "No link"], ...[...linked, ...recent].map((a): [number, string] => [a.id, a.title])]} />
          <Pick label="Show for" name="hours" value={2} options={HOURS.map((h) => [h, h === 1 ? "1 hour" : `${h} hours`])} /></div>
        <div className="acts"><button>{on ? "Update line" : "Show breaking line"}</button>{on && <button className="quiet" name="do" value="off" formNoValidate>Take it down</button>}</div>
      </form>
      <h2 id="top">Top stories</h2>
      <p className="soft">Number 1 is the lead, 2 and 3 stand below it. Places after that open the list of latest stories. With no picks, the newest stories fill the page.</p>
      {places.length ? <ol className="plain places">{places.map((a, i) => <li key={a.id} className={i ? undefined : "lead"}><span className="place">{i + 1}</span><Pic id={a.cover_id} />
        <span className="what" lang="hi"><a href={`/workspace/edit/${a.id}`}>{a.title}</a><span className="soft block-line">{a.cat_name}, {brief(a.published_at)}</span></span>
        <form className="inline end" method="post" action="/workspace/home/order"><input type="hidden" name="id" value={a.id} /><button className="quiet" name="do" value="up" disabled={!i} aria-label={`Move up: ${a.title}`}>Up</button><button className="quiet" name="do" value="down" disabled={i === places.length - 1} aria-label={`Move down: ${a.title}`}>Down</button><button className="quiet" name="do" value="remove" aria-label={`Remove: ${a.title}`}>Remove</button></form></li>)}</ol> : <p>No picks yet.</p>}
      <div className="bar"><h2>Add a story</h2><form><input type="search" name="q" defaultValue={q} placeholder="Find by headline" aria-label="Find by headline" /></form></div>
      {recent.some((a) => !ids.includes(a.id)) ? <ul className="plain places">{recent.filter((a) => !ids.includes(a.id)).slice(0, 15).map((a) => <li key={a.id}><Pic id={a.cover_id} /><span className="what" lang="hi">{a.title}<span className="soft block-line">{a.cat_name}, {brief(a.published_at)}</span></span>
        <form className="inline end" method="post" action="/workspace/home/order"><input type="hidden" name="id" value={a.id} /><button className="quiet" name="do" value="lead">Make lead</button><button className="quiet" name="do" value="add" disabled={ids.length >= 9}>Add</button></form></li>)}</ul> : <p>{q ? "No live article matches." : "No other live articles."}</p>}
    </Desk>);
});
newsroom.post("/workspace/home/breaking", async (c) => {
  const b = await body(c), text = b.get("text", 140), hours = Number(b.get("hours")), id = Number(b.get("article")) || 0, u = c.get("user")!;
  if (b.get("do") === "off") { await setSetting("breaking_until", "0"); await audit(u.id, "breaking.off"); return go(c, "/workspace/home", "The breaking line is off."); }
  if (!text || !HOURS.includes(hours)) return go(c, "/workspace/home", "", "Write the line and choose how long it shows.");
  await setSetting("breaking_text", text); await setSetting("breaking_article", id ? String(id) : ""); await setSetting("breaking_until", String(now() + hours * 3600e3));
  await audit(u.id, "breaking.on", id ? `article:${id}` : "", text);
  return go(c, "/workspace/home", "The breaking line is on the site.");
});
newsroom.post("/workspace/home/order", async (c) => {
  const b = await body(c), id = Number(b.get("id")) || 0, act = b.get("do"), ids = await pinned(), at = ids.indexOf(id);
  if (!(await one("select 1 from articles where id=? and status='published'", id))) return go(c, "/workspace/home", "", "That article is not live any more.");
  if (act === "add" && at < 0 && ids.length < 9) ids.push(id);
  if (act === "lead") { if (at >= 0) ids.splice(at, 1); ids.unshift(id); }
  if (act === "remove" && at >= 0) ids.splice(at, 1);
  const to = act === "up" ? at - 1 : act === "down" ? at + 1 : -1;
  if (at >= 0 && to >= 0 && to < ids.length) [ids[at], ids[to]] = [ids[to], ids[at]];
  await setPinned(ids); await audit(c.get("user")!.id, `home.${["add", "lead", "remove", "up", "down"].includes(act) ? act : "order"}`, `article:${id}`);
  return go(c, "/workspace/home");
});

/* ---------- planner ---------- */
const realDay = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : "");
newsroom.get("/workspace/planner", requireRole("writer"), async (c) => {
  const u = c.get("user")!, editor = atLeast(u, "editor"), cats = await categories();
  const days = Array.from({ length: 7 }, (_, i) => dayKey(now() + i * 864e5));
  const jobs = await all("select j.*,p.name who,a.status from assignments j left join users p on p.id=j.assignee_id left join articles a on a.id=j.article_id where j.done=0 order by j.due_day='', j.due_day, j.id");
  const planned = await all("select id,title,publish_at,author_id from articles where status='scheduled' order by publish_at");
  const from = dayStart(), out = await all("select id,title,published_at from articles where status='published' and is_sample=0 and published_at>=? order by published_at", from);
  const people = await all("select id,name from users where role<>'reader' and disabled=0 order by name");
  const done = await all("select j.id,j.title,p.name who,a.slug,a.status from assignments j left join users p on p.id=j.assignee_id left join articles a on a.id=j.article_id where j.done=1 order by j.id desc limit 10");
  return page(c, <Desk title="Planner" path="/workspace/planner" user={u} {...notes(c)}>
      <div className="week">{days.map((d, i) => {
        const go = planned.filter((a) => dayKey(a.publish_at) === d), due = jobs.filter((j) => j.due_day === d);
        return <section key={d}><h2>{i ? dayLabel(d, { weekday: "short" }) : "Today"} <span className="soft">{dayLabel(d)}</span></h2>
          {go.map((a) => <p key={a.id}><span className="soft">{new Date(a.publish_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" })}, goes live</span>{editor || a.author_id === u.id ? <a lang="hi" href={`/workspace/edit/${a.id}`}>{a.title}</a> : <span lang="hi">{a.title}</span>}</p>)}
          {due.map((j) => <p key={`j${j.id}`}><span className="soft">Due{j.who ? `, ${j.who}` : ""}</span><a lang="hi" href={`#job-${j.id}`}>{j.title}</a></p>)}
        </section>; })}</div>
      {editor && <section className="sheet today"><h2>Today, hour by hour</h2><DayLine out={out} next={planned.filter((a) => a.publish_at >= now() && a.publish_at < from + 864e5)} /></section>}
      <h2>Assignments</h2>
      {jobs.length ? <div className="scroll"><table><thead><tr><th>Story</th><th>Who</th><th>Due</th><th>State</th><th></th></tr></thead><tbody>{jobs.map((j) => {
        const own = j.assignee_id === u.id, late = j.due_day && j.due_day < days[0];
        return <tr key={j.id} id={`job-${j.id}`}><td lang="hi"><b>{j.title}</b>{j.category && <span className="chip">{cats.find((x) => x.slug === j.category)?.name}</span>}{j.details && <span className="soft block-line">{j.details}</span>}</td>
          <td>{editor ? <form className="inline" method="post" action={`/workspace/planner/${j.id}`}><select name="who" defaultValue={j.assignee_id ?? ""} aria-label={`Who writes ${j.title}`}><option value="">Nobody yet</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="quiet" name="do" value="assign">Set</button></form> : j.who ?? "Nobody yet"}</td>
          <td data-l="Due" className={late ? "bad" : undefined}>{j.due_day ? `${dayLabel(j.due_day)}${late ? ", late" : ""}` : "No date"}</td><td>{j.status ? <Status of={j.status} /> : "Not started"}</td>
          <td><form className="inline end" method="post" action={`/workspace/planner/${j.id}`}>
            {j.article_id ? (editor || own) && <a className="button quiet" href={`/workspace/edit/${j.article_id}`}>Open</a> : (own || editor || !j.assignee_id) && <button className="quiet" name="do" value="start">Start writing</button>}
            {(editor || own) && <button className="quiet" name="do" value="done">Done</button>}{editor && <button className="quiet danger" name="do" value="delete">Remove</button>}</form></td></tr>; })}</tbody></table></div> : <p>No open assignments.{editor ? " Add the first one below." : ""}</p>}
      {editor && <form className="card" method="post" action="/workspace/planner"><h2>New assignment</h2>
        <Field label="Story" name="title" required maxLength={200} lang="hi" /><Field label="What it should cover" name="details" maxLength={1000} lang="hi" />
        <div className="cols"><Pick label="Section" name="category" lang="hi" options={[["", "Any"], ...cats.map((x): [string, string] => [x.slug, x.name])]} /><Pick label="Who" name="who" options={[["", "Nobody yet"], ...people.map((p): [number, string] => [p.id, p.name])]} />
          <div className="field"><label htmlFor="due">Due date</label><input id="due" name="due" type="date" min={days[0]} /></div></div>
        <button>Add assignment</button></form>}
      {done.length > 0 && <details><summary>Finished lately</summary><ul className="plain lines">{done.map((j) => <li key={j.id}>{j.slug && j.status === "published" ? <a lang="hi" href={`/news/${j.slug}`}>{j.title}</a> : <span lang="hi">{j.title}</span>}<span className="soft">{j.who ?? ""}</span></li>)}</ul></details>}
    </Desk>);
});
const staffId = async (v: string) => (Number(v) && (await one("select 1 from users where id=? and role<>'reader' and disabled=0", Number(v))) ? Number(v) : null);
newsroom.post("/workspace/planner", requireRole("editor"), async (c) => {
  const b = await body(c), title = b.get("title", 200); if (!title) return go(c, "/workspace/planner", "", "Name the story.");
  const cat = (await categories()).some((x) => x.slug === b.get("category")) ? b.get("category") : "";
  await run("insert into assignments(title,details,category,assignee_id,due_day,created_by,created_at) values(?,?,?,?,?,?,?)", title, b.get("details", 1000), cat, await staffId(b.get("who")), realDay(b.get("due")), c.get("user")!.id, now());
  await audit(c.get("user")!.id, "assignment.add", "", title);
  return go(c, "/workspace/planner", "Assignment added.");
});
newsroom.post("/workspace/planner/:id", async (c) => {
  const u = c.get("user")!, editor = atLeast(u, "editor"), b = await body(c), act = b.get("do"), j = await one("select * from assignments where id=?", Number(c.req.param("id")) || 0);
  if (!j) return go(c, "/workspace/planner", "", "That assignment was removed.");
  const own = j.assignee_id === u.id, no = () => go(c, "/workspace/planner", "", "This assignment belongs to someone else.");
  if (act === "start") {
    if (!editor && !own && j.assignee_id) return no();
    if (j.article_id) return editor || own ? c.redirect(`/workspace/edit/${j.article_id}`, 303) : no();
    // The person who starts an open assignment takes it.
    const id = await createArticle({ title: j.title, category: (await categories()).find((x) => x.slug === j.category)?.slug ?? (await categories())[0].slug, author_id: j.assignee_id ?? u.id, slug: `draft-${now().toString(36)}` }, { user_id: u.id });
    await run("update assignments set article_id=?,assignee_id=coalesce(assignee_id,?) where id=?", id, u.id, j.id);
    if (j.details) await run("insert into notes(article_id,user_id,body,created_at) values(?,?,?,?)", id, j.created_by, j.details, now());
    return c.redirect(`/workspace/edit/${id}`, 303);
  }
  if (act === "done") { if (!editor && !own) return no(); await run("update assignments set done=1 where id=?", j.id); return go(c, "/workspace/planner", "Marked as done."); }
  if (!editor) return no();
  if (act === "assign") { await run("update assignments set assignee_id=? where id=?", await staffId(b.get("who")), j.id); return go(c, "/workspace/planner", "Saved."); }
  if (act === "delete") { await run("delete from assignments where id=?", j.id); await audit(u.id, "assignment.remove", "", j.title); return go(c, "/workspace/planner", "Assignment removed. Its article, if there is one, stays."); }
  return go(c, "/workspace/planner");
});

/* ---------- tags ---------- */
newsroom.get("/workspace/tags", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const rows = await all("select t.value tag,count(*) n,sum(a.status='published') live from articles a, json_each(a.tags) t where ?='' or instr(lower(t.value),lower(?))>0 group by t.value order by n desc, t.value limit 200", q, q);
  return page(c, <Desk title="Tags" path="/workspace/tags" user={c.get("user")!} {...notes(c)}>
      <div className="bar"><p className="soft">Give a tag the name of another one to join the two.</p><form><input type="search" name="q" defaultValue={q} placeholder="Find a tag" aria-label="Find a tag" /></form></div>
      {rows.length ? <div className="scroll"><table><thead><tr><th>Tag</th><th className="n">Articles</th><th></th></tr></thead><tbody>{rows.map((r) => <tr key={r.tag}><td lang="hi">{r.live ? <a href={`/tag/${encodeURIComponent(r.tag)}`}>{r.tag}</a> : r.tag}</td><td className="n" data-l="Articles">{num(r.n)}</td>
        <td><form className="inline end" method="post" action="/workspace/tags"><input type="hidden" name="tag" value={r.tag} /><input name="to" lang="hi" defaultValue={r.tag} aria-label={`New name for ${r.tag}`} maxLength={60} /><button className="quiet" name="do" value="rename">Rename</button><button className="quiet danger" name="do" value="remove">Remove</button></form></td></tr>)}</tbody></table></div> : <p>{q ? "No tag matches." : "No article has a tag yet."}</p>}
    </Desk>);
});
newsroom.post("/workspace/tags", async (c) => {
  const b = await body(c), tag = b.get("tag"), drop = b.get("do") === "remove", to = b.get("to", 60).replace(/[,،]/g, " ").trim();
  if (!drop && (!to || to === tag)) return go(c, "/workspace/tags", "", "Write a new name first.");
  const rows = await all("select id,tags from articles where exists(select 1 from json_each(tags) where value=?)", tag);
  for (const a of rows) {
    const list = parseList(a.tags).flatMap((t) => (t !== tag ? [t] : drop ? [] : [to]));
    await run("update articles set tags=? where id=?", JSON.stringify([...new Set(list)]), a.id); await reindex(a.id);
  }
  await audit(c.get("user")!.id, drop ? "tag.remove" : "tag.rename", "", drop ? tag : `${tag} → ${to}`);
  return go(c, "/workspace/tags", `${num(rows.length)} ${rows.length === 1 ? "article" : "articles"} changed.`);
});
