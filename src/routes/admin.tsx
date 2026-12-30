import { background } from "#platform";
import { Hono, type Context } from "hono";
import { config } from "../config.ts";
import { all, audit, categories, DEFAULTS, forgetCategories, now, one, run, setSetting, settings, type Row } from "../db.ts";
import type { Env } from "../types.ts";
import { createInvite, requireRole, ROLES, validEmail, type Role } from "../lib/auth.ts";
import { emailReady, mailLayout, sendMail } from "../lib/email.ts";
import { articleUrl, CLEARED, listPublished, removeArticle } from "../lib/content.ts";
import { dayKey, escapeHtml, parseList } from "../lib/text.ts";
import { aiName, aiSettings, CHOICES, hasAi, hasKey, inUse, usesClaude, usesCloudflare } from "../agent/ai.ts";
import { spentToday, tryClaude } from "../agent/claude.ts";
import { neuronsToday, tryCloudflare } from "../agent/cloudflare.ts";
import { listModels, usedToday } from "../agent/gemini.ts";
import { addSamples } from "../lib/samples.ts";
import { fetchFeed } from "../agent/feeds.ts";
import { isPib } from "../agent/pib.ts";
import { EDITOR_BRIEF } from "../agent/brief.ts";
import { APP, checkOpenverse, connectOpenverse, disconnectOpenverse, openverseState } from "../agent/openverse.ts";
import { agentNow, agentRunning, draftCluster, later, SOURCES, startAgent, stopAgent, windowOf } from "../agent/run.ts";
import { Desk, Field, Toggle, when } from "../views/admin-layout.tsx";
import { ReadsChart, readsPerDay } from "../views/chart.tsx";
import { Area, Pick } from "../views/form.tsx";
import { Raw } from "../views/layout.tsx";
import { page } from "../views/render.ts";
import { body, go, notes, num } from "./helpers.ts";

export const admin = new Hono<Env>();
admin.use("/admin/*", requireRole("admin"));
admin.use("/admin", requireRole("writer"));
const me = (c: Context<Env>) => c.get("user")!;

/* ---------- analytics ---------- */
admin.get("/admin", (c) => c.redirect("/workspace"));
const PERIODS = [7, 30, 90];
admin.get("/admin/analytics", async (c) => {
  const days = PERIODS.find((d) => String(d) === c.req.query("days")) ?? 30, data = await readsPerDay(days), since = data[0].d, from = Date.parse(`${since}T00:00:00+05:30`);
  const before = Number((await one("select sum(count) n from page_views where day>=? and day<?", dayKey(from - days * 864e5), since))!.n ?? 0), total = data.reduce((a, b) => a + b.n, 0), change = before ? Math.round(((total - before) / before) * 100) : null;
  const top = await all("select a.title,a.slug,sum(v.count) n from views v join articles a on a.id=v.article_id where v.day>=? group by a.id order by n desc limit 10", since);
  const refs = await all("select referrer,sum(count) n from page_views where day>=? group by referrer order by n desc limit 10", since);
  const sections = await all("select c.name,(select count(*) from articles a where a.category=c.slug and a.status='published' and a.published_at>=?) made,(select coalesce(sum(v.count),0) from views v join articles a on a.id=v.article_id where a.category=c.slug and v.day>=?) n from categories c order by n desc, c.position", from, since);
  const team = await all("select coalesce(u.name,'') name,count(*) made,coalesce(sum((select sum(v.count) from views v where v.article_id=a.id and v.day>=?)),0) n from articles a left join users u on u.id=a.author_id where a.status='published' and a.is_sample=0 and a.published_at>=? group by a.author_id order by made desc limit 30", since, from);
  const c1 = async (q: string, ...a: any[]) => num((await one(q, ...a))!.n);
  return page(c, <Desk title="Analytics" path="/admin/analytics" user={me(c)} {...notes(c)} actions={<nav className="tabs" aria-label="Period">{PERIODS.map((d) => <a key={d} href={`/admin/analytics?days=${d}`} aria-current={days === d ? "page" : undefined}>{d} days</a>)}</nav>}>
      <div className="sheet"><dl className="figures">
        <div><dt>Page reads, last {days} days</dt><dd>{num(total)}<span className="soft">{change === null ? "No earlier period to compare" : change === 0 ? "Same as the period before" : `${Math.abs(change)}% ${change > 0 ? "more" : "fewer"} than the period before`}</span></dd></div>
        <div><dt>Articles published</dt><dd>{await c1("select count(*) n from articles where status='published' and published_at>=?", from)}</dd></div>
        <div><dt>New accounts</dt><dd>{await c1("select count(*) n from users where created_at>=?", from)}<span className="soft">{await c1("select count(*) n from users")} in all</span></dd></div>
        <div><dt>Newsletter readers</dt><dd>{await c1("select count(*) n from subscribers where status='active'")}</dd></div>
      </dl>
      <h2>Page reads per day</h2>
      <ReadsChart data={data} /></div>
      <div className="halves"><section className="sheet"><h2>Most read articles</h2>{top.length ? <table><tbody>{top.map((r) => <tr key={r.slug}><td lang="hi"><a href={`/news/${r.slug}`}>{r.title}</a></td><td className="n">{num(r.n)}</td></tr>)}</tbody></table> : <p>No reads counted yet.</p>}</section>
        <section className="sheet"><h2>Where readers come from</h2>{refs.length ? <table><tbody>{refs.map((r) => <tr key={r.referrer}><td>{r.referrer || "Direct or unknown"}</td><td className="n">{num(r.n)}</td></tr>)}</tbody></table> : <p>No visits counted yet.</p>}</section>
        <section className="sheet"><h2>Sections</h2><table><thead><tr><th>Section</th><th className="n">Published</th><th className="n">Reads</th></tr></thead><tbody>{sections.map((r) => <tr key={r.name}><td lang="hi">{r.name}</td><td className="n">{num(r.made)}</td><td className="n">{num(r.n)}</td></tr>)}</tbody></table></section>
        <section className="sheet"><h2>Bylines</h2>{team.length ? <table><thead><tr><th>Byline</th><th className="n">Published</th><th className="n">Reads</th></tr></thead><tbody>{team.map((r) => <tr key={r.name}><td>{r.name || "News desk"}</td><td className="n">{num(r.made)}</td><td className="n">{num(r.n)}</td></tr>)}</tbody></table> : <p>Nothing was published in this period.</p>}</section></div>
      <p className="soft" style={{ marginTop: 18 }}>Counted without cookies or personal data. A read counts after four seconds on screen. Known bots are left out.</p>
    </Desk>,
  );
});

/* ---------- sections ---------- */
/** Addresses the site already uses, so a section cannot hide a page. */
const TAKEN = "about account admin api auth author bookmarks contact corrections cron css fonts forgot healthz invite js latest login logout media news newsletter privacy reset rss search series setup signup tag terms trending workspace".split(" ");
const renumber = async (order: string[]) => { for (const [i, slug] of order.entries()) await run("update categories set position=? where slug=?", i, slug); forgetCategories(); };
admin.get("/admin/sections", async (c) => {
  const rows = await all("select c.*,(select count(*) from articles a where a.category=c.slug) n from categories c order by c.position, c.slug");
  return page(c, <Desk title="Sections" path="/admin/sections" user={me(c)} {...notes(c)}>
      <p className="soft">The order here is the order in the site's menu and on the home page. A section's address stays the same, so links keep working.</p>
      {rows.map((s, i) => <form key={s.slug} className="card row" method="post" action={`/admin/sections/${s.slug}`}><Field id={`name-${s.slug}`} label="Name" name="name" value={s.name} required maxLength={40} lang="hi" /><Field id={`blurb-${s.slug}`} label="What it covers" name="blurb" value={s.blurb} maxLength={200} lang="hi" />
        <div className="inline"><button className="quiet" name="do" value="save">Save</button><button className="quiet" name="do" value="up" formNoValidate disabled={!i}>Up</button><button className="quiet" name="do" value="down" formNoValidate disabled={i === rows.length - 1}>Down</button><button className="quiet danger" name="do" value="delete" formNoValidate disabled={s.n > 0 || rows.length < 2}>Delete</button></div>
        <p className="soft full">/{s.slug}, {num(s.n)} {s.n === 1 ? "article" : "articles"}{s.n > 0 && ". Move its articles before deleting it."}</p></form>)}
      <form className="card" method="post" action="/admin/sections"><h2>New section</h2><div className="cols"><Field label="Name" name="name" required maxLength={40} lang="hi" /><Field label="Address" name="slug" required pattern="[a-z]{2,24}" hint="One short word in small English letters, such as mausam." /></div><Field label="What it covers" name="blurb" maxLength={200} lang="hi" /><button>Add section</button></form>
    </Desk>);
});
admin.post("/admin/sections", async (c) => {
  const b = await body(c), slug = b.get("slug"), name = b.get("name", 40);
  if (!name || !/^[a-z]{2,24}$/.test(slug)) return go(c, "/admin/sections", "", "Give a name, and an address of 2 to 24 small English letters.");
  if (TAKEN.includes(slug) || (await one("select 1 from categories where slug=?", slug))) return go(c, "/admin/sections", "", `The address /${slug} is already in use.`);
  await run("insert into categories(slug,name,color,blurb,position) values(?,?,'blue',?,(select coalesce(max(position),0)+1 from categories))", slug, name, b.get("blurb", 200)); forgetCategories();
  await audit(me(c).id, "section.add", slug, name); return go(c, "/admin/sections", "Section added.");
});
admin.post("/admin/sections/:slug", async (c) => {
  const slug = c.req.param("slug"), b = await body(c), act = b.get("do"), order = (await all("select slug from categories order by position, slug")).map((r) => r.slug as string), at = order.indexOf(slug);
  if (at < 0) return go(c, "/admin/sections", "", "That section was deleted.");
  if (act === "up" || act === "down") { const to = act === "up" ? at - 1 : at + 1; if (to < 0 || to >= order.length) return go(c, "/admin/sections"); [order[at], order[to]] = [order[to], order[at]]; await renumber(order); }
  else if (act === "delete") {
    if (order.length < 2 || (await one("select 1 from articles where category=?", slug))) return go(c, "/admin/sections", "", "Only an empty section can be deleted, and one must remain.");
    await run("delete from categories where slug=?", slug); forgetCategories();
  } else { if (!b.get("name")) return go(c, "/admin/sections", "", "A section needs a name."); await run("update categories set name=?,blurb=? where slug=?", b.get("name", 40), b.get("blurb", 200), slug); forgetCategories(); }
  await audit(me(c).id, `section.${["up", "down", "delete"].includes(act) ? act : "update"}`, slug);
  return go(c, "/admin/sections", act === "delete" ? "Section deleted." : "Saved.");
});

/* ---------- news agent ---------- */
const AGENT_FIELDS: [string, string, number, number, string?][] = [
  ["agent_interval_min", "Minutes between runs", 15, 1440], ["agent_min_outlets", "Outlets needed when there is no government source", 2, 10, "Never below 2, so no draft rests on one outlet."],
  ["agent_drafts_per_run", "Most drafts in one run", 1, 20], ["agent_window_hours", "Use reports from the last hours", 6, 72, "Counted from when the source published them. Never longer than reports are kept."], ["agent_keep_hours", "Delete collected reports after hours", 6, 72, "Counted from when the source published them, checked every five minutes. Auto-publish holds an article whose news is older than this. Articles and drafts stay, with the names and links of their sources."],
  ["agent_daily_calls", "Gemini writing calls a day", 1, 5000, "A story uses one, or two when the first version is too short. Set this to the writing model's daily limit in Google AI Studio."],
  ["agent_daily_calls_facts", "Gemini reading and checking calls a day", 1, 20000, "A story uses about three: reading, fact check and photo choice."], ["agent_words", "Words to aim for in a story", 300, 1800, "650 asks for 500 to 750 words. A story stays shorter when the sources say less."], ["agent_min_words", "Leave a story shorter than this many words", 0, 800, "It then never becomes a draft."],
  ["similarity_run_words", "Block when this many words in a row match a source", 6, 15], ["similarity_overlap_pct", "Block when this % of phrases match one source", 5, 25],
];
admin.get("/admin/agent", async (c) => {
  const saved = await settings(), s = await aiSettings(), feeds = await all("select f.*,(select count(*) from items i where i.feed_id=f.id) items from feeds f order by outlet");
  const stories = await all("select c.*,exists(select 1 from items i join feeds f on f.id=i.feed_id where i.cluster_id=c.id and f.official=1) official from clusters c where (outlets>=2 or official) and updated_at>? order by status='new' desc, official desc, outlets desc, updated_at desc limit 40", now() - 2 * 864e5);
  const reports = stories.length ? await all(`select i.cluster_id,i.outlet,i.title,i.url from items i join feeds f on f.id=i.feed_id where i.cluster_id in (${stories.map(() => "?").join(",")}) order by f.official desc, i.published_at desc`, ...stories.map((x) => x.id)) : [];
  const held = (await one("select count(*) n, count(distinct cluster_id) g from items where page_status<>? and published_at>0", CLEARED))!;
  const runs = await all("select * from agent_runs order by id desc limit 8"), autoCats = parseList(s.autopublish_categories);
  const table = (list: Row[]) => <div className="scroll"><table><thead><tr><th>Outlet and feed</th><th>Last read</th><th className="n">Stories kept</th><th></th></tr></thead><tbody>{list.map((f) => <tr key={f.id}>
        <td><b lang="hi">{f.outlet}</b>{f.official ? <span className="chip">Government</span> : null}<br /><span className="soft url">{f.url}</span>{f.last_error && <span className="bad">{f.last_error}</span>}</td><td data-l="Last read">{when(f.last_ok_at)}</td><td className="n" data-l="Stories kept">{f.items}</td>
        <td><form className="inline" method="post" action={`/admin/agent/feed/${f.id}`}><button className="quiet" name="do" value="test">Read now</button><button className="quiet" name="do" value="toggle">{f.enabled ? "Pause" : "Resume"}</button>{!f.official && <button className="quiet" name="do" value="pages">{f.read_pages ? "Feed only" : "Read full pages"}</button>}<button className="quiet" name="do" value="official">{f.official ? "Not government" : "Mark as government"}</button><button className="quiet danger" name="do" value="delete">Remove</button></form></td></tr>)}</tbody></table></div>;
  const wider = openverseState(saved), doing = agentNow(), used = [s.agent_model_facts, s.agent_model_write], claude = usesClaude(s), cloud = usesCloudflare(s), ai = inUse(s), chosen = CHOICES.find((x) => x.id === s.agent_ai) ?? ai;
  return page(c, <Desk title="News agent" path="/admin/agent" user={me(c)} {...notes(c)} actions={<form method="post" action={doing ? "/admin/agent/stop" : "/admin/agent/run"}><button className={doing ? "danger" : undefined}>{doing ? "Stop the run" : "Run now"}</button></form>}>
      {doing && <div className="card" role="status"><h2>The agent is working</h2><p lang="hi">{doing.doing}</p><p className="soft">Started {Math.max(1, Math.round((now() - doing.since) / 60e3))} min ago{doing.left ? `, ${doing.left} more ${doing.left === 1 ? "story" : "stories"} after this one` : ""}. A story takes 2 to 4 minutes. You can ask for a story of your own meanwhile: it is written next. <a href="/admin/agent">Reload to see where it is</a></p></div>}
      <form className="card" id="model" method="post" action="/admin/agent/ai">
        <h2>AI model</h2>
        <p>{!hasAi() ? "No AI has a key yet. Stories are collected and grouped, but nothing can be written." : chosen !== ai ? `You chose ${chosen.name}. ${chosen.id === "cloudflare" ? `It is not available here, so ${ai.name} does the work.` : `It has no key yet, so ${ai.name} does the work until you add one.`}` : cloud && hasKey("gemini") ? `${ai.name} writes the articles. Gemini reads the reports and checks the facts.` : `${ai.name} reads the reports and writes the articles.`}</p>
        <fieldset><legend>Which AI should write?</legend>{CHOICES.map((x) => <label key={x.id} className="toggle"><input type="radio" name="agent_ai" value={x.id} defaultChecked={x.id === chosen.id} /><span><b>{x.name}</b> <span className="chip">{x.paid ? "Paid" : "Free"}</span> <span className={hasKey(x.id) ? "good" : "bad"}>{x.id === "cloudflare" ? (hasKey(x.id) ? "Ready, needs no key" : "Only on Cloudflare") : hasKey(x.id) ? "Key is set up" : "Needs a key"}</span><span className="soft">{x.about}</span></span></label>)}</fieldset>
        <Field label="Most to spend on Claude in a day, in US cents" name="agent_claude_cents" type="number" min={1} max={5000} value={s.agent_claude_cents} hint={`Writing stops for the day at this amount. Spent today: about ${(100 * (await spentToday())).toFixed(1)} cents.`} required />
        <Field label="Most neurons for Workers AI in a day" name="agent_cf_neurons" type="number" min={100} max={1000000} value={s.agent_cf_neurons} hint={`Cloudflare gives 10,000 free a day to all your sites together, and NaiveBit uses them too. A story takes roughly 100 to 300. Used here today: ${num(Math.round(await neuronsToday()))}.`} required />
        <div className="acts"><button>Save</button> <button className="quiet" formAction="/admin/agent/models" formNoValidate>Test the AI in use</button></div>
        {(["claude", "gemini"] as const).filter((k) => !hasKey(k)).map((k) => <details key={k}><summary>{`How to add the ${k === "claude" ? "Claude" : "Gemini"} key`}</summary><ol>
          <li>{k === "claude" ? <>Make a key in the <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener noreferrer">Claude Console</a>, and buy credit under Billing. The smallest amount is $5.</> : <>Make a free key in <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>.</>}</li>
          <li>In the Cloudflare dashboard, open Workers &amp; Pages, then latestnews, then Settings, then Variables and Secrets.</li>
          <li>Press Add, choose the type Secret, enter the name <b>{k === "claude" ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY"}</b>, paste the key as the value, and press Deploy.</li></ol></details>)}
      </form>
      <p>{s.agent_enabled === "1" ? `Runs every ${s.agent_interval_min} minutes.` : "Not running on a schedule."} {claude || used[0].startsWith("@cf/") ? "" : `Gemini calls today: ${await usedToday(used[0])} of ${s.agent_daily_calls_facts} for reading and checking${cloud ? "" : `, ${await usedToday(used[1])} of ${s.agent_daily_calls} for writing`}.`} Drafts {s.autopublish === "1" ? "can go out without an editor" : "wait for an editor"}: <a href="/admin/autopublish">auto-publish controls</a>.</p>
      <nav className="tabs jump" aria-label="On this page"><a href="#stories">Stories</a><a href="#sources">Sources</a><a href="#settings">Settings</a><a href="#runs">Recent runs</a></nav>
      <h2 id="stories">Stories</h2><p className="soft">Government releases, and events that several outlets reported. Reports of the same event stand under one headline. Collected now: {num(held.n)} reports in {num(held.g)} stories. Each is deleted {s.agent_keep_hours} hours after its source published it.</p>
      {stories.length ? <div className="scroll"><table><thead><tr><th>Story</th><th className="n">Sources</th><th>State</th><th></th></tr></thead><tbody>{stories.map((x) => <tr>
        <td lang="hi">{x.title}{x.note && <span className="soft" lang="en"> {x.note}</span>}<details><summary lang="en">Reports</summary><ul className="plain">{reports.filter((r) => r.cluster_id === x.id).map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noopener noreferrer"><b>{r.outlet}</b> {r.title}</a></li>)}</ul></details></td><td className="n" data-l="Sources">{x.outlets}{x.official ? <span className="chip">Government</span> : null}</td><td>{({ new: "Waiting", drafted: "Drafted", thin: "Left", dismissed: "Dismissed" } as any)[x.status]}</td>
        <td>{x.article_id ? <a href={`/workspace/edit/${x.article_id}`}>Open draft</a> : x.status !== "dismissed" && <form className="inline" method="post" action={`/admin/agent/story/${x.id}`}><button className="quiet" name="do" value="draft" disabled={!hasAi()}>Draft</button><button className="quiet" name="do" value="dismiss">Dismiss</button></form>}</td></tr>)}</tbody></table></div> : <p>No shared stories yet. Press Run now to read the feeds.</p>}
      <h2 id="sources">Sources</h2>
      <p className="soft">The agent reads RSS feeds and obeys each site's robots.txt. Pages marked as paid are always skipped. It reads full pages so it can find every fact, and never copies an outlet's sentences or photos. Some outlets' terms do not allow this, so check them and choose Feed only where needed. Mark a source as government only if its site lets anyone reuse its text and photos: the agent trusts what it says without a second source.</p>
      {table(feeds.filter((f) => !isPib(f.url)))}
      <details><summary>Press Information Bureau: {feeds.filter((f) => isPib(f.url) && f.enabled).length} offices on, {feeds.filter((f) => isPib(f.url) && f.last_error).length} with an error</summary>{table(feeds.filter((f) => isPib(f.url)))}</details>
      <form className="card row" method="post" action="/admin/agent/feed"><Field label="Outlet name" name="outlet" required lang="hi" /><Field label="RSS address" name="url" type="url" required placeholder="https://" /><button>Add source</button></form>
      <h2 id="settings">Settings</h2>
      <form className="card" method="post" action="/admin/agent/settings">
        <Toggle label="Run on a schedule" name="agent_enabled" on={s.agent_enabled === "1"} hint="Drafts go to Review. Nothing is published by this switch." />
        <Area label="Editor's brief" name="agent_brief" value={s.agent_brief || EDITOR_BRIEF} rows={18} description="What the AI is told about its job as editor of the site. Change it freely, in English or Hindi. Rules on accuracy, attribution and copying are added after it and cannot be removed here. Empty it to get the original back." />
        <Pick label="Stories to write about" name="agent_sources" value={s.agent_sources} options={SOURCES.map(([k, l]) => [k, l])} />
        <Toggle label="Use details that only one outlet reported" name="agent_use_single" on={s.agent_use_single === "1"} hint="They make stories fuller. The article says that a media report claims them." />
        <Toggle label="Use photos from government releases" name="photo_release" on={s.photo_release === "1"} hint="The Press Information Bureau allows this when the source is named, so each photo carries a credit and a link." />
        <Toggle label="Use a news site's own photo when its page allows it" name="photo_source" on={s.photo_source === "1"} hint="Only when the page itself puts that photo under a Creative Commons licence that allows use on a site with ads. Most news sites do not, and their photos are left alone." />
        <Toggle label="Use file photos of the person or place" name="photo_commons" on={s.photo_commons === "1"} hint="From Wikipedia and Wikimedia Commons, and from Openverse once it is connected. Only photos whose licence allows it, such as government ones and Creative Commons, labelled as file photos. Never used for crime, court or death stories." />
        <Toggle label="Use a general photo of the same subject when there is no other" name="photo_subject" on={s.photo_subject === "1"} hint="A bus for a story about a bus accident. Free photos from Openverse, Google's Open Images and Wikimedia Commons, marked for readers as representative (प्रतीकात्मक तस्वीर). Published stories without a photo get one too. No photo is used on two articles, and a story stays without one if nothing fits." />
        <div className="cols">{AGENT_FIELDS.map(([k, l, min, max, hint]) => <Field label={l} name={k} type="number" min={min} max={max} value={saved[k]} hint={hint} required />)}
          <Field label="Gemini model that finds facts" name="agent_model_facts" value={saved.agent_model_facts} required /><Field label="Gemini model that writes" name="agent_model_write" value={saved.agent_model_write} required /></div>
        <div className="acts"><button>Save agent settings</button></div>
      </form>
      <form className="card" id="photos" method="post" action="/admin/agent/openverse">
        <h2>More free photos</h2>
        {wider === "on" ? <><p><span className="good">Openverse is connected.</span> The photo search now covers hundreds of millions of openly licensed photos, most of them from Flickr.</p><div className="acts"><button className="quiet" name="do" value="check">Test the connection</button> <button className="quiet danger" name="do" value="off">Disconnect</button></div></>
          : wider === "waiting" ? <><p>Openverse has sent you an email. Open the link in it, then press the button.</p><div className="acts"><button name="do" value="check">I opened the link</button> <button className="quiet" name="do" value="off">Start again</button></div></>
          : <><p>Openverse is a free search, run by WordPress, over hundreds of millions of photos that may be reused, most of them from Flickr. It needs an email address to give the site a key.</p>
            <Field label="Your email address" name="email" type="email" required hint={`Openverse gets this address, the name "${APP.name}" with a number, and this description: "${APP.description}"`} />
            <div className="acts"><button name="do" value="connect">Connect Openverse</button></div></>}
      </form>
      <h2 id="runs">Recent runs</h2>
      {runs.length ? runs.map((r) => <details><summary>{when(r.started_at)}: {r.finished_at ? `${r.fetched} feeds read, ${r.new_items} new reports, ${r.drafted} drafts${r.published ? `, ${r.published} published` : ""}` : r.id === doing?.id ? "running now" : "cut off"}</summary><pre lang="hi">{r.log || "No problems."}</pre></details>) : <p>The agent has not run yet.</p>}
    </Desk>,
  );
});
admin.post("/admin/agent/run", async (c) => { if (agentRunning()) return go(c, "/admin/agent", "", "The agent is already running."); await startAgent("manual"); await audit(me(c).id, "agent.run"); return go(c, "/admin/agent", "The agent has started. Reload in a minute to see the result."); });
admin.post("/admin/agent/stop", async (c) => {
  if (!(await stopAgent())) return go(c, "/admin/agent", "The run had already ended.");
  await audit(me(c).id, "agent.stop"); return go(c, "/admin/agent", "The run is stopped. If a story was being written, it still arrives in Review as a draft.");
});
admin.post("/admin/agent/ai", async (c) => {
  const b = await body(c), before = await settings(), id = b.get("agent_ai"), choice = CHOICES.find((x) => x.id === id), cents = Number(b.get("agent_claude_cents")), neurons = Number(b.get("agent_cf_neurons"));
  if (!choice) return go(c, "/admin/agent", "", "Choose an AI model.");
  if (!Number.isInteger(cents) || cents < 1 || cents > 5000) return go(c, "/admin/agent", "", "The daily limit must be between 1 and 5000 cents.");
  if (!Number.isInteger(neurons) || neurons < 100 || neurons > 1e6) return go(c, "/admin/agent", "", "The daily limit for Workers AI must be between 100 and 1,000,000 neurons.");
  const changed = [before.agent_cf_neurons !== String(neurons) && `agent_cf_neurons: ${before.agent_cf_neurons} → ${neurons}`, before.agent_ai !== id && `agent_ai: ${before.agent_ai} → ${id}`, before.agent_claude_cents !== String(cents) && `agent_claude_cents: ${before.agent_claude_cents} → ${cents}`].filter(Boolean);
  await setSetting("agent_ai", id); await setSetting("agent_claude_cents", String(cents)); await setSetting("agent_cf_neurons", String(neurons));
  if (changed.length) await audit(me(c).id, "settings.agent", "", changed.join("; "));
  return go(c, "/admin/agent", hasKey(id) ? `Saved. ${choice.name} now does the work.` : id === "cloudflare" ? "Saved. Workers AI works only when the site runs on Cloudflare." : `Saved. ${choice.name} starts once its key is added.`);
});
admin.post("/admin/agent/models", async (c) => {
  try {
    const s = await aiSettings(), { name } = inUse(s);
    if (usesClaude(s)) { await tryClaude(s.agent_model_write); return go(c, "/admin/agent", `The key works, and ${name} answers.`); }
    if (usesCloudflare(s)) await tryCloudflare(s.agent_model_write);
    if (s.agent_model_facts.startsWith("@cf/")) return go(c, "/admin/agent", `${name} answers.`);
    const list = await listModels(), missing = [s.agent_model_facts, s.agent_model_write].filter((m) => !m.startsWith("@cf/") && !list.includes(m));
    return missing.length ? go(c, "/admin/agent", "", `The key works, but it has no model named ${missing.join(" or ")}. Available: ${list.filter((m) => /flash/.test(m)).slice(0, 12).join(", ")}`) : go(c, "/admin/agent", usesCloudflare(s) ? `${name} answers, and the Gemini key works.` : `The key works, and ${name} is available.`);
  } catch (e) { return go(c, "/admin/agent", "", (e as Error).message); }
});
admin.post("/admin/agent/openverse", async (c) => {
  const b = await body(c), act = b.get("do"), at = "/admin/agent";
  try {
    if (act === "off") { await disconnectOpenverse(); await audit(me(c).id, "openverse.off"); return go(c, at, "Openverse is disconnected."); }
    if (act === "check") return (await checkOpenverse()) ? go(c, at, "Openverse works. Stories without a photo are searched again.") : go(c, at, "", "Openverse is still waiting for you to open the link in its email.");
    const email = b.get("email", 200); if (!/^\S+@\S+\.\S+$/.test(email)) return go(c, at, "", "Enter an email address.");
    await connectOpenverse(email); await audit(me(c).id, "openverse.connect"); return go(c, at, "Openverse has sent you an email. Open the link in it, then press the button here.");
  } catch (e) { return go(c, at, "", `Openverse did not work: ${(e as Error).message}. Try again later.`); }
});
admin.post("/admin/agent/settings", async (c) => {
  const b = await body(c), before = { ...(await settings()) }, changed: string[] = [];
  const put = async (k: string, v: string) => { if (before[k] !== v) { await setSetting(k, v); changed.push(`${k}: ${before[k]} → ${v}`); } };
  for (const [k, l, min, max] of AGENT_FIELDS) {
    const v = Number(b.get(k)); if (!Number.isInteger(v) || v < min || v > max) return go(c, "/admin/agent", "", `"${l}" must be between ${min} and ${max}.`);
    await put(k, String(v));
  }
  for (const k of ["agent_model_facts", "agent_model_write"]) { if (!/^[\w.-]{3,80}$/.test(b.get(k))) return go(c, "/admin/agent", "", "Enter a valid model name."); await put(k, b.get(k)); }
  for (const k of ["agent_enabled", "agent_use_single", "photo_release", "photo_source", "photo_commons", "photo_subject"]) await put(k, b.has(k) ? "1" : "0");
  if (SOURCES.some(([k]) => k === b.get("agent_sources"))) await put("agent_sources", b.get("agent_sources"));
  const brief = b.get("agent_brief", 8000).replace(/\r\n/g, "\n") || EDITOR_BRIEF;
  if (before.agent_brief !== brief) { await setSetting("agent_brief", brief); changed.push("agent_brief changed"); }
  if (changed.length) await audit(me(c).id, "settings.agent", "", changed.join("; "));
  return go(c, "/admin/agent", "Agent settings saved.");
});
admin.post("/admin/agent/feed", async (c) => {
  const b = await body(c); let u: URL; try { u = new URL(b.get("url")); } catch { return go(c, "/admin/agent", "", "Enter the full RSS address."); }
  if (!/^https?:$/.test(u.protocol) || !b.get("outlet")) return go(c, "/admin/agent", "", "Enter a name and a web address.");
  await run("insert or ignore into feeds(outlet,url,read_pages) values(?,?,1)", b.get("outlet", 60), u.href); await audit(me(c).id, "feed.add", u.href);
  return go(c, "/admin/agent", "Source added. Press Read now to test it.");
});
admin.post("/admin/agent/feed/:id", async (c) => {
  const f = await one("select * from feeds where id=?", Number(c.req.param("id"))), act = (await body(c)).get("do"); if (!f) return go(c, "/admin/agent");
  let ok = "Saved.";
  if (act === "test") { try { const r = await fetchFeed(f, windowOf(await settings())); ok = `${f.outlet}: ${r.total} reports in the feed, ${r.added} new.`; } catch (e) { return go(c, "/admin/agent", "", `${f.outlet}: ${(e as any).cause?.message || (e as Error).message}`); } }
  if (act === "toggle") await run("update feeds set enabled=1-enabled where id=?", f.id);
  if (act === "pages") await run("update feeds set read_pages=1-read_pages where id=?", f.id);
  if (act === "official") await run("update feeds set official=1-official where id=?", f.id);
  if (act === "delete") { await run("delete from items where feed_id=? and (cluster_id is null or cluster_id not in (select id from clusters where article_id is not null))", f.id);
    if (await one("select 1 from items where feed_id=?", f.id)) { await run("update feeds set enabled=0 where id=?", f.id); return go(c, "/admin/agent", "", "Some drafts still rely on this outlet's reports, so it was paused instead."); }
    await run("delete from feeds where id=?", f.id); ok = "Outlet removed."; }
  if (act !== "test") await audit(me(c).id, `feed.${act}`, f.url);
  return go(c, "/admin/agent", ok);
});
admin.post("/admin/agent/story/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if ((await body(c)).get("do") === "dismiss") { await run("update clusters set status='dismissed' where id=? and article_id is null", id); return go(c, "/admin/agent"); }
  const u = me(c).id;
  const wait = agentRunning();
  if (!later(`story:${id}`, () => draftCluster(id, u), (why) => run("update clusters set note=? where id=? and article_id is null", why.slice(0, 300), id))) return go(c, "/admin/agent", "This story is already waiting to be written.");
  if (wait) return go(c, "/admin/agent", "Your story is written next, as soon as the agent has finished the one it is on. Reload in a few minutes.");
  return go(c, "/admin/agent", `${aiName(await settings())} is writing the story. Reload in a few minutes: the draft, or the reason there is none, appears beside it.`);
});

/* ---------- users ---------- */
admin.get("/admin/users", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const rows = await all("select id,email,name,role,disabled,email_verified,created_at,last_login_at from users where ?='' or email like ? or name like ? order by role='reader', created_at desc limit 200", q, `%${q}%`, `%${q}%`);
  const inv = await all("select email,role,expires_at from invites where used_at is null and expires_at>? order by created_at desc", now());
  return page(c, <Desk title="Users" path="/admin/users" user={me(c)} {...notes(c)}>
      <form className="card row" method="post" action="/admin/users/invite"><Field label="Email" name="email" type="email" required /><Pick label="Role" name="role" value="writer" options={["writer", "editor", "admin"].map((r) => [r, r])} /><button>Create invite</button></form>
      <p className="soft">Writers submit work for review. Editors review and publish. Admins also manage people, the agent and settings.</p>
      {inv.length > 0 && <><h2>Open invites</h2><div className="scroll"><table><tbody>{inv.map((i) => <tr><td>{i.email}</td><td>{i.role}</td><td>Until {when(i.expires_at)}</td></tr>)}</tbody></table></div></>}
      <div className="bar"><h2>People</h2><form><input type="search" name="q" defaultValue={q} placeholder="Find by name or email" aria-label="Find by name or email" /></form></div>
      <div className="scroll"><table><thead><tr><th>Person</th><th>Role</th><th>Last sign-in</th><th></th></tr></thead><tbody>{rows.map((u) => <tr><td><b>{u.name}</b><br /><span className="soft">{u.email}{!u.email_verified && ", email not confirmed"}</span></td>
        <td><form className="inline" method="post" action={`/admin/users/${u.id}`}><select name="role" defaultValue={u.role} aria-label={`Role of ${u.name}`}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select><button className="quiet" name="do" value="role">Change</button></form></td><td data-l="Last sign-in">{when(u.last_login_at)}</td>
        <td><form method="post" action={`/admin/users/${u.id}`}><button className={`quiet${u.disabled ? "" : " danger"}`} name="do" value="disable">{u.disabled ? "Allow again" : "Block"}</button></form></td></tr>)}</tbody></table></div>
    </Desk>,
  );
});
admin.post("/admin/users/invite", async (c) => {
  const b = await body(c), email = b.get("email").toLowerCase(), role = b.get("role") as Role;
  if (!validEmail(email) || !["writer", "editor", "admin"].includes(role)) return go(c, "/admin/users", "", "Enter a valid email and role.");
  const link = await createInvite(email, role, me(c).id), s = await settings();
  const sent = await sendMail(email, `${s.site_name}: टीम में आपका न्योता`, mailLayout(s.site_name, `<p>आपको ${s.site_name} की टीम में जुड़ने का न्योता मिला है।</p><p><a href="${link}">खाता शुरू करें</a></p><p>यह लिंक 7 दिन तक चलेगा।</p>`), { secret: link });
  await audit(me(c).id, "user.invite", email, role);
  // Shown once and never put in an address bar or log.
  return page(c, <Desk title="Invite created" path="/admin/users" user={me(c)}><p>{sent ? `Sent to ${email}.` : `Email is not set up, so send this link to ${email} yourself.`} It works once, for 7 days.</p><p className="card url">{link}</p><p><a href="/admin/users">Back to users</a></p></Desk>);
});
admin.post("/admin/users/:id", async (c) => {
  const b = await body(c), u = await one("select * from users where id=?", Number(c.req.param("id"))); if (!u) return go(c, "/admin/users");
  if (u.id === me(c).id) return go(c, "/admin/users", "", "You cannot change your own role or block yourself. Ask another admin.");
  if (b.get("do") === "role") {
    const r = b.get("role") as Role; if (!ROLES.includes(r)) return go(c, "/admin/users");
    const { uniqueUserSlug } = await import("../lib/auth.ts");
    await run("update users set role=?, slug=coalesce(slug,?) where id=?", r, r === "reader" ? null : await uniqueUserSlug(u.name || "team"), u.id); await audit(me(c).id, "user.role", u.email, `${u.role} → ${r}`);
  } else { await run("update users set disabled=1-disabled where id=?", u.id); await audit(me(c).id, u.disabled ? "user.unblock" : "user.block", u.email); }
  await run("delete from sessions where user_id=?", u.id);
  return go(c, "/admin/users", `${u.name || u.email} updated.`);
});

/* ---------- newsletter ---------- */
async function digest(subject: string, intro: string, token: string) {
  const s = await settings(); let items = await listPublished("a.is_sample=0 and a.published_at>?", [now() - 26 * 3600e3], 8);
  if (!items.length) items = await listPublished("a.is_sample=0", [], 8);
  const stop = `${config.siteUrl}/newsletter/unsubscribe/${token}`;
  return { count: items.length, stop, html: mailLayout(s.site_name, `<h1 style="font-size:22px;line-height:1.4">${escapeHtml(subject)}</h1>${intro ? `<p>${escapeHtml(intro)}</p>` : ""}${items.map((a) => `<p style="margin:22px 0 0"><a href="${articleUrl(a)}" style="color:#141b2d;font-size:18px;font-weight:700;text-decoration:none">${escapeHtml(a.title)}</a><br>${escapeHtml(a.dek)}</p>`).join("")}<p style="margin-top:32px;font-size:13px;color:#535d76">आपने ${s.site_name} का न्यूज़लेटर चुना था। <a href="${stop}">इसे बंद करें</a>${s.publisher_address ? `<br>${escapeHtml(s.publisher_address)}` : ""}</p>`) };
}
let sending = false;
admin.get("/admin/newsletter", async (c) => {
  const n = Number((await one("select count(*) n from subscribers where status='active'"))!.n), past = await all("select * from newsletters order by id desc limit 20");
  const today = new Date().toLocaleDateString("hi-IN-u-nu-latn", { timeZone: "Asia/Kolkata", day: "numeric", month: "long" });
  const subject = c.req.query("subject") ?? `${today} की बड़ी ख़बरें`, intro = c.req.query("intro") ?? "", d = await digest(subject, intro, "preview");
  return page(c, <Desk title="Newsletter" path="/admin/newsletter" user={me(c)} {...notes(c)}>
      {!emailReady() && <p className="msg">Email is not set up, so nothing can be sent. Set SMTP_URL and MAIL_FROM on the server.</p>}
      <p>{num(n)} confirmed readers. The letter lists the newest stories from the last day.</p>
      <form className="card" method="post" action="/admin/newsletter"><Field label="Subject" name="subject" value={subject} required lang="hi" /><Field label="Opening line" name="intro" value={intro} lang="hi" />
        <div className="acts"><button className="quiet" formAction="/admin/newsletter" formMethod="get">Refresh preview</button> <button className="quiet" name="do" value="test">Send a test to me</button> <button name="do" value="send" disabled={!emailReady() || !n || !d.count || sending}>Send to {num(n)} readers</button></div></form>
      <h2>Preview</h2><Raw className="card mail" html={d.html} />
      {past.length > 0 && <><h2>Sent</h2><div className="scroll"><table><tbody>{past.map((p) => <tr><td lang="hi">{p.subject}</td><td>{when(p.created_at)}</td><td>{p.sent_count} sent{p.failed_count ? `, ${p.failed_count} failed` : ""}</td></tr>)}</tbody></table></div></>}
      <p><a href="/admin/newsletter/subscribers.csv">Download readers as CSV</a></p>
    </Desk>,
  );
});
admin.post("/admin/newsletter", async (c) => {
  const b = await body(c), subject = b.get("subject", 150), intro = b.get("intro", 400), u = me(c); if (!subject) return go(c, "/admin/newsletter", "", "Write a subject.");
  if (b.get("do") === "test") { const d = await digest(subject, intro, "test"); return (await sendMail(u.email, `[Test] ${subject}`, d.html)) ? go(c, "/admin/newsletter", `Test sent to ${u.email}.`) : go(c, "/admin/newsletter", "", "The test was not sent. See the email log."); }
  if (sending || !emailReady()) return go(c, "/admin/newsletter", "", sending ? "A letter is already being sent." : "Email is not set up.");
  if (!(await digest(subject, intro, "x")).count) return go(c, "/admin/newsletter", "", "There are no published articles to send.");
  sending = true;
  const { id } = await run("insert into newsletters(subject,html,user_id,created_at) values(?,?,?,?)", subject, (await digest(subject, intro, "")).html, u.id, now());
  await audit(u.id, "newsletter.send", `newsletter:${id}`, subject);
  background(async () => {
    try { for (const r of await all("select email,token from subscribers where status='active'")) {
      const d = await digest(subject, intro, r.token), ok = await sendMail(r.email, subject, d.html, { headers: { "List-Unsubscribe": `<${d.stop}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
      await run(`update newsletters set ${ok ? "sent_count=sent_count+1" : "failed_count=failed_count+1"} where id=?`, id);
    } } catch (e) { console.error("newsletter", e); } finally { sending = false; }
  });
  return go(c, "/admin/newsletter", "Sending has started. The count below grows as letters go out.");
});
const csv = (rows: Row[]) => { if (!rows.length) return ""; const k = Object.keys(rows[0]), cell = (v: any) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }; return "\ufeff" + [k.join(","), ...rows.map((r) => k.map((x) => cell(r[x])).join(","))].join("\r\n"); };
const file = (c: Context, name: string, type: string, data: string) => c.body(data, 200, { "content-type": `${type}; charset=utf-8`, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" });
admin.get("/admin/newsletter/subscribers.csv", async (c) => { await audit(me(c).id, "export.subscribers"); return file(c, "subscribers.csv", "text/csv", csv(await all("select email,status,datetime(created_at/1000,'unixepoch') joined from subscribers order by id"))); });

/* ---------- messages ---------- */
admin.get("/admin/messages", async (c) => {
  const rows = await all("select * from messages order by handled, id desc limit 200");
  return page(c, <Desk title="Messages" path="/admin/messages" user={me(c)}>{rows.length ? rows.map((m) => <article className="card"><p><b>{m.name}</b> <a href={`mailto:${m.email}`}>{m.email}</a> <span className="chip">{m.topic}</span> <span className="soft">{when(m.created_at)}</span></p><p style={{ whiteSpace: "pre-wrap" }}>{m.body}</p><form method="post" action={`/admin/messages/${m.id}`}><button className="quiet">{m.handled ? "Mark as open" : "Mark as handled"}</button></form></article>) : <p>No messages from readers yet.</p>}</Desk>);
});
admin.post("/admin/messages/:id", async (c) => { await run("update messages set handled=1-handled where id=?", Number(c.req.param("id"))); return go(c, "/admin/messages"); });

/* ---------- ads and settings ---------- */
admin.get("/admin/ads", async (c) => {
  const s = await settings();
  return page(c, <Desk title="Ads" path="/admin/ads" user={me(c)} {...notes(c)}>
      <form className="card" method="post" action="/admin/ads">
        <Field label="AdSense publisher ID" name="ads_publisher" value={s.ads_publisher} placeholder="ca-pub-0000000000000000" pattern="ca-pub-[0-9]{16}" hint="Saving this also fills in /ads.txt." />
        <Toggle label="Show ads" name="ads_enabled" on={s.ads_enabled === "1"} hint="Turn on after Google approves this site in AdSense." />
        <h2>Ad unit numbers</h2><p className="soft">Copy each number from AdSense, Ads, By ad unit. A place without a number shows nothing.</p>
        <div className="cols">{[["ads_slot_home", "Home page, below the lead"], ["ads_slot_feed", "In lists, after the sixth story"], ["ads_slot_article", "Inside long articles"], ["ads_slot_end", "After an article"]].map(([k, l]) => <Field label={l} name={k} value={s[k]} inputMode="numeric" pattern="[0-9]{6,16}" />)}</div>
        <button>Save ad settings</button>
      </form>
      <h2>What keeps this within AdSense rules</h2>
      <ul><li>No ads on sign-in, account, search, saved, contact, policy, error or empty pages.</li><li>Every ad is labelled, kept apart from links, and has space reserved so the page does not jump.</li><li>Signed-in staff never see ads, so nobody clicks them by accident.</li><li>Ads are turned off on drafts about deaths, sexual violence, communal tension or self-harm. Editors can turn them off on any article.</li><li>For readers in the EEA, the UK and Switzerland, turn on Google's consent message in AdSense, Privacy and messaging.</li></ul>
    </Desk>,
  );
});
admin.post("/admin/ads", async (c) => {
  const b = await body(c), pubId = b.get("ads_publisher"), slots = ["ads_slot_home", "ads_slot_feed", "ads_slot_article", "ads_slot_end"];
  if (pubId && !/^ca-pub-\d{16}$/.test(pubId)) return go(c, "/admin/ads", "", "The publisher ID looks like ca-pub- followed by 16 digits.");
  if (b.has("ads_enabled") && !pubId) return go(c, "/admin/ads", "", "Add the publisher ID before turning ads on.");
  for (const k of slots) { if (b.get(k) && !/^\d{6,16}$/.test(b.get(k))) return go(c, "/admin/ads", "", "Ad unit numbers contain digits only."); }
  for (const k of ["ads_publisher", ...slots]) await setSetting(k, b.get(k)); await setSetting("ads_enabled", b.has("ads_enabled") ? "1" : "0");
  await audit(me(c).id, "settings.ads", "", `${pubId || "no publisher"}, ads ${b.has("ads_enabled") ? "on" : "off"}`); return go(c, "/admin/ads", "Ad settings saved.");
});
const SITE: [string, string, string?][] = [["site_name", "Site name"], ["site_name_hi", "Name in Hindi"], ["tagline", "Tagline"], ["site_description", "Description for search engines"], ["desk_name", "Byline for desk articles"], ["contact_email", "Public contact email"], ["publisher_name", "Publisher's legal name", "Google News expects readers to be able to see who runs the site."], ["publisher_address", "Publisher's address"], ["grievance_name", "Grievance officer's name", "India's IT Rules ask digital news publishers to name one."], ["grievance_email", "Grievance officer's email"]];
admin.get("/admin/settings", async (c) => {
  const s = await settings(), samples = Number((await one("select count(*) n from articles where is_sample=1"))!.n), total = Number((await one("select count(*) n from articles"))!.n);
  return page(c, <Desk title="Settings" path="/admin/settings" user={me(c)} {...notes(c)}>
      <form className="card" method="post" action="/admin/settings"><div className="cols">{SITE.map(([k, l, h]) => <Field label={l} name={k} value={s[k]} hint={h} lang="hi" />)}</div>
        <Toggle label="Keep the site out of search engines" name="noindex" on={s.noindex === "1"} hint="Leave this off. When it is on, Google and other search engines drop every page of the site." />
        <Toggle label="Show source outlets under AI-assisted articles" name="show_sources" on={s.show_sources === "1"} hint="Off by default. Google's spam policy lists republishing other sites' content without adding value or citing the source as scraping, so turning this on is safer for search." />
        <Toggle label="Label AI-assisted articles" name="show_ai_label" on={s.show_ai_label === "1"} hint="When off, nothing on the public site says that AI helped with a story." />
        <button>Save settings</button></form>
      {samples > 0 && <form className="card" method="post" action="/admin/samples"><h2>Sample articles</h2><p>{samples} sample articles are on the site. They stay out of the sitemap, RSS and newsletter.</p><button className="quiet danger">Delete all sample articles</button></form>}
      {total === 0 && <form className="card" method="post" action="/admin/samples/add"><h2>Sample articles</h2><p>There are no articles yet. Ten marked samples show how the site looks. You can delete them here later.</p><button className="quiet">Add sample articles</button></form>}
    </Desk>,
  );
});
admin.post("/admin/settings", async (c) => {
  const b = await body(c), old = { ...(await settings()) }, ch: string[] = [];
  if (!b.get("site_name")) return go(c, "/admin/settings", "", "The site needs a name.");
  for (const k of ["contact_email", "grievance_email"]) if (b.get(k) && !validEmail(b.get(k))) return go(c, "/admin/settings", "", "Check the email addresses.");
  for (const k of [...SITE.map((x) => x[0]), "noindex", "show_sources", "show_ai_label"]) { const v = k in DEFAULTS && ["noindex", "show_sources", "show_ai_label"].includes(k) ? (b.has(k) ? "1" : "0") : b.get(k, 400); if (old[k] !== v) { await setSetting(k, v); ch.push(k); } }
  if (ch.length) await audit(me(c).id, "settings.site", "", ch.join(", ")); return go(c, "/admin/settings", "Settings saved.");
});
admin.post("/admin/samples/add", async (c) => { const n = await addSamples(); await audit(me(c).id, "article.add_samples", "", String(n)); return go(c, "/admin/settings", `${n} sample articles added.`); });
admin.post("/admin/samples", async (c) => {
  const rows = await all("select id from articles where is_sample=1"); for (const r of rows) await removeArticle(r.id);
  await audit(me(c).id, "article.delete_samples", "", String(rows.length)); return go(c, "/admin/settings", `${rows.length} sample articles deleted.`);
});

/* ---------- logs and backup ---------- */
admin.get("/admin/audit", async (c) => {
  const q = (c.req.query("q") ?? "").trim(), rows = await all("select x.*,u.name from audit x left join users u on u.id=x.user_id where ?='' or x.action like ? or x.target like ? or u.name like ? order by x.id desc limit 300", q, `%${q}%`, `%${q}%`, `%${q}%`);
  return page(c, <Desk title="Audit log" path="/admin/audit" user={me(c)}><form className="bar"><input type="search" name="q" defaultValue={q} placeholder="Find an action or person" aria-label="Find an action or person" /></form><div className="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>{rows.map((r) => <tr><td>{when(r.created_at)}</td><td>{r.name ?? "System"}</td><td>{r.action.replace(/[._]/g, " ")} <span className="soft">{r.target}</span></td><td>{r.detail}</td></tr>)}</tbody></table></div></Desk>);
});
admin.get("/admin/email", async (c) => {
  const rows = await all("select * from outbox order by id desc limit 200");
  return page(c, <Desk title="Email log" path="/admin/email" user={me(c)}>{!emailReady() && <p className="msg">Email is not set up. Messages are listed here but not sent. Sign-in codes appear in the server log.</p>}{rows.length ? <div className="scroll"><table><thead><tr><th>When</th><th>To</th><th>Subject</th><th>Result</th></tr></thead><tbody>{rows.map((r) => <tr><td>{when(r.created_at)}</td><td>{r.to_email}</td><td lang="hi">{r.subject}</td><td>{({ sent: "Sent", failed: "Failed", not_sent: "Not sent" } as any)[r.status]} <span className="bad">{r.error}</span></td></tr>)}</tbody></table></div> : <p>No email has gone out yet.</p>}</Desk>);
});
export const BACKUP_TABLES = ["settings", "categories", "users", "series", "media", "articles", "versions", "corrections", "notes", "assignments", "bookmarks", "subscribers", "newsletters", "messages", "views", "page_views", "audit", "feeds", "auto_decisions"];
admin.get("/admin/backup", async (c) => page(c, <Desk title="Backup" path="/admin/backup" user={me(c)}>
    <div className="card"><h2>Full backup</h2><p>Articles with history, images, users, readers, settings and logs in one JSON file. Passwords and sign-ins are left out, so staff reset their passwords after a restore.</p><p className="soft">The file contains email addresses. Keep it private.</p><a className="button" href="/admin/backup/full.json">Download backup</a></div>
    <div className="card"><h2>Articles only</h2><p>A spreadsheet of every article with its text.</p><a className="button quiet" href="/admin/backup/articles.csv">Download articles as CSV</a></div>
    <div className="card"><h2>Restore</h2><p>On a server with an empty database, run <code>npm run restore -- backup.json</code>.</p></div>
  </Desk>,
));
/** A few rows at a time and only as fast as the download goes, because images can make this large. */
async function* backupParts(): AsyncGenerator<string> {
  yield `{"format":1,"created_at":${now()},"tables":{`;
  for (const [i, t] of BACKUP_TABLES.entries()) {
    yield `${i ? "," : ""}"${t}":[`;
    const step = t === "media" ? 2 : 50;
    for (let off = 0; ; off += step) {
      const rows = await all(`select * from ${t} limit ${step} offset ${off}`);
      for (const [k, r] of rows.entries()) {
        if (t === "users") delete r.password_hash;
        if (r.bytes) r.bytes = { base64: Buffer.from(r.bytes).toString("base64") };
        yield (off + k ? "," : "") + JSON.stringify(r);
      }
      if (rows.length < step) break;
    }
    yield "]";
  }
  yield "}}";
}
admin.get("/admin/backup/full.json", async (c) => {
  await audit(me(c).id, "export.backup");
  const enc = new TextEncoder(), name = `backup-${dayKey()}.json`, parts = backupParts();
  const stream = new ReadableStream({ async pull(ctl) { const { value, done } = await parts.next(); if (done) ctl.close(); else ctl.enqueue(enc.encode(value)); } });
  return c.body(stream, 200, { "content-type": "application/json", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" });
});
admin.get("/admin/backup/articles.csv", async (c) => { await audit(me(c).id, "export.articles"); return file(c, "articles.csv", "text/csv", csv(await all("select id,status,origin,category,title,dek,slug,body,tags,datetime(published_at/1000,'unixepoch') published from articles order by id"))); });
