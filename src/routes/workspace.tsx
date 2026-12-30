import type { ReactNode } from "react";
import { Hono, type Context } from "hono";
import { sniff } from "../lib/images.ts";
import { all, audit, categories, now, one, run, settings, type Row } from "../db.ts";
import type { Env } from "../types.ts";
import { atLeast, limited, requireRole } from "../lib/auth.ts";
import { hasAi, hasKey, usesClaude } from "../agent/ai.ts";
import { later, redraft } from "../agent/run.ts";
import { DONE, rewording, startReword } from "../agent/reword.ts";
import { advise, assist, canAssist } from "../agent/assist.ts";
import { QuotaError } from "../agent/gemini.ts";
import { blockers, createArticle, fullArticle, listPublished, publish, publishAnyway, removeArticle, runChecks, saveArticle, search, snapshot, unpublish, wouldBlock, type ArticleInput } from "../lib/content.ts";
import { dayKey, parseList, plain, slugify } from "../lib/text.ts";
import { articlePage } from "./public.tsx";
import { asset } from "../views/layout.tsx";
import { brief, DeleteLink, Desk, Field, Menu, STATUS, Status, when } from "../views/admin-layout.tsx";
import { Pick } from "../views/form.tsx";
import { Icon, type IconName } from "../views/icons.tsx";
import { page } from "../views/render.ts";
import { body, go, notes, num } from "./helpers.ts";

export const workspace = new Hono<Env>();
workspace.use("/workspace/*", requireRole("writer"));

/** The address of an article that has no headline yet. */
const PLACEHOLDER = /^draft-[a-z0-9]{8}$/;
/** Writers reach their own work until it is published. Editors reach everything. */
const mayEdit = (u: Row, a: Row) => atLeast(u, "editor") || (a.author_id === u.id && a.origin === "human" && ["draft", "review", "changes"].includes(a.status));
/** Writers may delete their own drafts. Editors may delete anything. */
const mayDelete = (u: Row, a: Row) => atLeast(u, "editor") || (a.author_id === u.id && a.origin === "human" && a.status === "draft");
async function load(c: Context<Env>) {
  const a = await fullArticle("a.id=?", Number(c.req.param("id")) || 0);
  return a && mayEdit(c.get("user")!, a) ? a : null;
}

const NEEDS: Record<string, [string, string]> = {
  cover: ["No cover image", "a.cover_id is null"], search: ["No search description", "a.seo_description=''"], numbers: ["Numbers to check", "json_array_length(a.checks,'$.numbers')>0"], ai: ["AI drafts", "a.origin='ai'"],
};
const SORTS: Record<string, [string, string]> = { changed: ["Last changed", "a.updated_at desc"], published: ["Last published", "a.published_at desc"], reads: ["Most read, 30 days", "reads desc"], title: ["Headline", "a.title"] };
const PER = 50;
workspace.get("/workspace/articles", async (c) => {
  const u = c.get("user")!, editor = atLeast(u, "editor"), get = (k: string) => (c.req.query(k) ?? "").trim();
  const st = Object.hasOwn(STATUS, get("status")) ? get("status") : "", q = get("q"), sec = get("section"), by = editor ? get("by") : "me", needs = Object.hasOwn(NEEDS, get("needs")) ? get("needs") : "", sort = Object.hasOwn(SORTS, get("sort")) ? get("sort") : "changed", at = Math.max(1, parseInt(get("page")) || 1);
  const where = ["1=1"], args: any[] = [];
  if (by === "me") { where.push("a.author_id=?"); args.push(u.id); } else if (by === "desk") where.push("a.author_id is null"); else if (Number(by)) { where.push("a.author_id=?"); args.push(Number(by)); }
  if (sec) { where.push("a.category=?"); args.push(sec); }
  if (needs) where.push(NEEDS[needs][1]);
  // Not LIKE: Cloudflare caps its patterns at 50 bytes, which is about 15 Hindi letters.
  if (q) { where.push("instr(lower(a.title),lower(?))>0"); args.push(q); }
  const counts = Object.fromEntries((await all(`select a.status,count(*) n from articles a where ${where.join(" and ")} group by a.status`, ...args)).map((r) => [r.status, r.n]));
  if (st) { where.push("a.status=?"); args.push(st); }
  const rows = await all(`select a.id,a.title,a.status,a.origin,a.updated_at,a.published_at,a.publish_at,a.is_sample,a.featured,a.checks,a.slug,a.cover_id,a.author_id,c.name cat,u.name author,(select coalesce(sum(count),0) from views v where v.article_id=a.id and v.day>=?) reads
    from articles a join categories c on c.slug=a.category left join users u on u.id=a.author_id where ${where.join(" and ")} order by ${SORTS[sort][1]}, a.id desc limit ? offset ?`, dayKey(now() - 29 * 864e5), ...args, PER + 1, (at - 1) * PER);
  const s = await settings(), cats = await categories(), people = editor ? await all("select id,name from users where role<>'reader' order by name") : [];
  const link = (x: Record<string, string | number>) => { const p = new URLSearchParams(Object.entries({ status: st, q, section: sec, by: editor ? by : "", needs, sort: sort === "changed" ? "" : sort, ...x }).filter(([, v]) => v).map(([k, v]) => [k, String(v)])); return `/workspace/articles${p.size ? `?${p}` : ""}`; };
  const here = link({ page: at > 1 ? at : "" });
  return page(c, <Desk title={st === "review" ? "Review" : "Articles"} path={st === "review" ? "/workspace/articles?status=review" : "/workspace/articles"} user={u} {...notes(c)}>
      <nav className="tabs" aria-label="Status"><a href={link({ status: "" })} aria-current={!st ? "page" : undefined}>All</a>{Object.entries(STATUS).map(([k, v]) => <a key={k} href={link({ status: k })} aria-current={st === k ? "page" : undefined}>{v} <span className="soft">{counts[k] ?? 0}</span></a>)}</nav>
      <form className="filters" data-auto>
        {st && <input type="hidden" name="status" value={st} />}
        <input type="search" name="q" defaultValue={q} placeholder="Find by headline" aria-label="Find by headline" />
        <select name="section" defaultValue={sec} aria-label="Section" lang="hi"><option value="" lang="en">All sections</option>{cats.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select>
        {editor && <select name="by" defaultValue={by} aria-label="Byline"><option value="">Everyone</option><option value="me">Me</option><option value="desk">News desk</option>{people.filter((p) => p.id !== u.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        <select name="needs" defaultValue={needs} aria-label="Show only"><option value="">No other filter</option>{Object.entries(NEEDS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
        <select name="sort" defaultValue={sort} aria-label="Order">{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
        <button className="quiet">Show</button>
      </form>
      {rows.length ? <form method="post" action="/workspace/bulk"><input type="hidden" name="back" value={here} />
        <table className="stories"><thead><tr>{editor && <th className="tick"><input type="checkbox" data-all aria-label="Select all" /></th>}<th colSpan={2}>Headline</th><th>Status</th><th className="n">Reads, 30 days</th><th>Changed</th><th><span className="hide">Actions</span></th></tr></thead><tbody>
        {rows.slice(0, PER).map((a) => { const k = JSON.parse(a.checks || "{}"); return <tr key={a.id}>
          {editor && <td className="tick"><input type="checkbox" name="id" value={a.id} aria-label={`Select ${a.title || "article"}`} /></td>}
          <td className="pic">{a.cover_id ? <img src={`/media/${a.cover_id}`} alt="" width="84" height="56" loading="lazy" /> : <span className="soft">No photo</span>}</td>
          <td className="what" lang="hi"><a href={`/workspace/edit/${a.id}`}>{a.title || "(No headline)"}</a>
            <span className="soft">{a.cat}, {a.origin === "ai" ? "AI draft" : a.author ?? s.desk_name}{a.featured > 0 && a.status === "published" ? <span className="chip">{a.featured === 1 ? "Lead" : `Home, place ${a.featured}`}</span> : null}{a.is_sample ? <span className="chip">Sample</span> : null}{k.tooClose && <span className="chip bad">Too close to a source</span>}{k.numbers?.length > 0 && <span className="chip warn">Check numbers</span>}</span></td>
          <td className="nowrap"><Status of={a.status} />{a.status === "scheduled" && <span className="soft block-line">{brief(a.publish_at)}</span>}</td><td className="n reads">{a.published_at ? num(a.reads) : ""}</td><td className="nowrap changed">{brief(a.updated_at)}</td>
          <td className="does">{a.status === "published" && <a className="icon" href={`/news/${a.slug}`} target="_blank" aria-label={`View on the site: ${a.title}`} title="View on the site"><Icon name="open" /></a>}{mayDelete(u, a) && <DeleteLink id={a.id} title={a.title} back={here} />}</td></tr>; })}
        </tbody></table>
        {editor && <div className="bulk"><b data-picked>With the selected articles</b><button name="do" value="publish">Publish</button><button name="do" value="unpublish">Unpublish</button><button name="do" value="no_ads">Turn ads off</button>
          <span className="move"><select name="to" aria-label="Section to move to" lang="hi">{cats.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select><button name="do" value="move">Move</button></span><button className="drop-it" name="do" value="delete"><Icon name="trash" />Delete</button></div>}
      </form> : <p>{q || sec || needs || (editor && by) ? "No article matches these filters." : st === "review" ? "Nothing is waiting for review." : "No articles here yet."}</p>}
      {(at > 1 || rows.length > PER) && <p className="acts">{at > 1 && <a className="button quiet" href={link({ page: at - 1 })}>Previous</a>}{rows.length > PER && <a className="button quiet" href={link({ page: at + 1 })}>Next</a>}</p>}
    </Desk>,
  );
});
/** Forms may only lead back to the dashboard or the article list. */
const backTo = (asked: string) => (/^\/workspace(\/articles)?(\?|$)/.test(asked) ? asked : "/workspace/articles");
workspace.post("/workspace/bulk", requireRole("editor"), async (c) => {
  const b = await body(c), u = c.get("user")!, act = b.get("do"), to = b.get("to"), back = backTo(b.get("back", 1000));
  const ids = [...new Set(b.list("id").map(Number))].filter(Boolean).slice(0, PER);
  if (!ids.length) return go(c, back, "", "Select at least one article first.");
  if (act === "delete") return c.redirect(`/workspace/delete?${new URLSearchParams([...ids.map((id) => ["id", String(id)]), ["back", back]])}`, 303);
  if (act === "move" && !(await categories()).some((x) => x.slug === to)) return go(c, back, "", "Choose a section.");
  let done = 0; const left: string[] = [];
  for (const id of ids) {
    const a = await one("select id,title,status from articles where id=?", id); if (!a) continue;
    if (act === "publish") { if (a.status === "published") continue; const why = await publish(id, u.id); if (why.length) { left.push(`${a.title || "(No headline)"}: ${why[0]}`); continue; } }
    else if (act === "unpublish") { if (a.status !== "published") continue; await unpublish(id, u.id); }
    else if (act === "move" || act === "no_ads") { await run(`update articles set ${act === "move" ? "category=?" : "no_ads=?"},version=version+1 where id=?`, act === "move" ? to : 1, id); await audit(u.id, `article.${act}`, `article:${id}`, act === "move" ? to : ""); }
    else return go(c, back);
    done++;
  }
  const word = { publish: "published", unpublish: "unpublished", move: "moved", no_ads: "now without ads" }[act];
  return go(c, back, `${done} ${done === 1 ? "article" : "articles"} ${word}.`, left.length ? `${left.length} not published. ${left.slice(0, 5).join(" ")}` : "");
});

/* ---------- deleting ---------- */
const PICKED = `select a.id,a.title,a.status,a.origin,a.author_id,a.cover_id,a.publish_at,c.name cat,u.name author,(select coalesce(sum(count),0) from views v where v.article_id=a.id) reads,
  (select group_concat(p.name,', ') from editing e join users p on p.id=e.user_id where e.article_id=a.id and e.at>? and e.user_id<>?) open
  from articles a join categories c on c.slug=a.category left join users u on u.id=a.author_id`;
const picked = (ids: string[], u: Row) => { const n = [...new Set(ids.map(Number))].filter(Number.isSafeInteger).slice(0, PER); return n.length ? all(`${PICKED} where a.id in (${n.map(() => "?").join(",")}) order by a.status='published' desc, a.updated_at desc`, now() - 60e3, u.id, ...n) : Promise.resolve([] as Row[]); };
const stories = (n: number) => `${n} ${n === 1 ? "article" : "articles"}`;
workspace.get("/workspace/delete", async (c) => {
  const u = c.get("user")!, asked = await picked(c.req.queries("id") ?? [], u), rows = asked.filter((a) => mayDelete(u, a)), back = backTo(c.req.query("back") ?? "");
  if (!rows.length) return go(c, back, "", asked.length ? "You can only delete your own drafts. Ask an editor to delete this one." : "That article was already deleted.");
  const live = rows.filter((a) => a.status === "published").length, s = await settings(), busy = rows.filter((a) => a.open);
  return page(c, <Desk title={rows.length === 1 ? "Delete this article?" : `Delete ${stories(rows.length)}?`} path="/workspace/articles" user={u} {...notes(c)}>
      <form className="sheet confirm" method="post" action="/workspace/delete"><input type="hidden" name="back" value={back} />
        <p>The text, history, team notes and read counts are removed for good. This cannot be undone.{rows.some((a) => a.origin === "ai") && " The news agent can still write about the same event if new reports come in."}</p>
        <ul className="plain lines">{rows.map((a) => <li key={a.id}><input type="hidden" name="id" value={a.id} /><span lang="hi"><b>{a.title || "(No headline)"}</b><span className="soft block-line">{a.cat}, {a.origin === "ai" ? "AI draft" : a.author ?? s.desk_name}, <span lang="en">{num(a.reads)} {Number(a.reads) === 1 ? "read" : "reads"}</span></span></span><Status of={a.status} /></li>)}</ul>
        {busy.length > 0 && <p className="warn">{busy.map((a) => `${a.open} has “${a.title || "(No headline)"}” open right now.`).join(" ")}</p>}
        {live > 0 && <label className="toggle danger"><input type="checkbox" name="live" value="1" required={live === rows.length} /><span><b>{live === 1 ? "Also delete the live article" : `Also delete the ${live} live articles`}</b><span className="soft">{live === 1 ? "Readers can see it now. Its address stops working within a minute, also in search results and shared links." : "Readers can see them now. Their addresses stop working within a minute, also in search results and shared links."}{live < rows.length && ` Leave this empty to keep ${live === 1 ? "it" : "them"}.`}</span></span></label>}
        <div className="acts"><button className="danger">Delete for good</button><a className="button quiet" href={back}>Keep {rows.length === 1 ? "it" : "them"}</a>{atLeast(u, "admin") && <a href="/admin/backup">Download a backup first</a>}</div>
      </form>
    </Desk>);
});
workspace.post("/workspace/delete", async (c) => {
  const u = c.get("user")!, b = await body(c), back = backTo(b.get("back", 1000)), rows = await picked(b.list("id"), u);
  let done = 0, kept = 0, not = 0;
  for (const a of rows) {
    if (!mayDelete(u, a)) { not++; continue; }
    if (a.status === "published" && !b.has("live")) { kept++; continue; }
    await removeArticle(a.id); await audit(u.id, "article.delete", `article:${a.id}`, a.title); done++;
  }
  const why = [kept && `${stories(kept)} kept, because ${kept === 1 ? "it is" : "they are"} live.`, not && `${stories(not)} not deleted. You can only delete your own drafts.`].filter(Boolean).join(" ");
  return go(c, back, done ? `${stories(done)} deleted.` : "", why || (done ? "" : "Nothing was deleted."));
});
workspace.post("/workspace/new", async (c) => {
  const u = c.get("user")!;
  const id = await createArticle({ title: "", category: (await categories())[0].slug, author_id: u.id, slug: `draft-${now().toString(36)}` }, { user_id: u.id });
  return c.redirect(`/workspace/edit/${id}`, 303);
});

/** The tools most stories need stand in the open, with their names. The others are one press away under "More tools". */
const TOOLS: [string, string, IconName?][] = [["h2", "Heading"], ["ul", "List", "list"], ["link", "Link", "link"], ["image", "Photo", "image"]];
const MORE_TOOLS: [string, string, IconName?][] = [["h3", "Small heading"], ["italic", "Italic"], ["quote", "Quote", "quote"], ["video", "YouTube video", "video"], ["table", "Table", "table"], ["also", "Also read link", "list"]];
const Tools = ({ set }: { set: typeof TOOLS }) => <>{set.map(([d, l, icon]) => <button key={d} type="button" data-cmd={d}>{icon && <Icon name={icon} />}{l}</button>)}</>;
/** One folded job beside the text. They share a name, so opening one closes the last. */
const Box = ({ title, note, open, children }: { title: string; note?: ReactNode; open?: boolean; children: ReactNode }) => <details name="box" open={open}><summary><span>{title}</span>{note && <span className="soft">{note}</span>}</summary>{children}</details>;
workspace.get("/workspace/edit/:id", async (c) => {
  const u = c.get("user")!, a = await load(c);
  if (!a) return c.notFound();
  const editor = atLeast(u, "editor"), cats = await categories(), live = a.status === "published";
  const series = await all("select id,title from series order by id desc");
  const people = editor ? await all("select id,name from users where role<>'reader' and disabled=0 order by name") : [];
  const items = a.cluster_id && editor ? await all("select outlet,title,url,page_status from items where cluster_id=? order by (select official from feeds f where f.id=feed_id) desc, outlet", a.cluster_id) : [];
  const k = a.cluster_id ? await runChecks(a.id) : {} as any;
  const extra = JSON.parse(a.checks || "{}");
  const talk = await all("select n.*,u.name from notes n left join users u on u.id=n.user_id where n.article_id=? order by n.id", a.id);
  const doubts = editor && items.length ? [k.numbers?.length > 0, extra.flags?.length > 0, extra.disagreements?.length > 0, extra.unsupported?.length > 0, extra.unchecked, k.releaseOverlapPct >= 30].filter(Boolean).length : 0;
  // Let through by an admin: the note says so, and nothing asks for rewording any more.
  const forced = live && k.tooClose ? extra.forced : null, close = !!k.tooClose && !forced;
  const forcer = forced ? (await one("select name from users where id=?", forced.by))?.name : "";
  const state = { id: a.id, version: a.version, status: a.status, body: a.body, live, cover: a.cover_id, close, doubts };
  const heads = extra.headlines?.length > 1 && !a.published_at;
  return page(c, <Desk title={a.title ? "Edit article" : "New article"} path="/workspace/articles" user={u} wide {...notes(c)} actions={<>
      <span className="stage"><Status of={a.status} /></span><span id="saved" role="status" className="soft">{live ? "" : "Saved"}</span>
      <button type="button" className="quiet" id="preview">Preview</button>
      <Menu>
        <button type="button" className="on-phone" id="preview-2">Preview</button>
        {live && <a href={`/news/${a.slug}`} target="_blank">Open on the site</a>}
        <button type="button" id="history">Older versions</button><button type="button" id="focus">Show only the text</button>
        {a.origin === "human" && <button type="button" id="copy">Copy to a new draft</button>}
        {editor && live && <button type="button" id="unpublish" data-stay>Unpublish</button>}
        {editor && live && <a className="danger" href={`/workspace/delete?id=${a.id}`}>Delete live article</a>}
        {(editor || a.status === "draft") && !live && <button type="button" className="danger" id="delete" data-stay>Delete article</button>}
      </Menu>
      {live ? <button type="button" id="update-live">Update live article</button>
        : editor ? <button type="button" id="publish">Publish</button> : a.status === "review" ? <span>Waiting for review</span> : <button type="button" id="submit">Send for review</button>}
    </>}>
      {a.review_note && <p className="msg"><b>Note from review:</b> {a.review_note}</p>}
      <p className="msg" id="others" role="status" hidden></p>
      <div className="composer" id="composer" data-state={JSON.stringify(state)}>
        <section className="write" lang="hi">
          <textarea id="title" rows={1} placeholder="शीर्षक लिखें" aria-label="Headline" defaultValue={a.title} />
          <textarea id="dek" rows={1} placeholder="एक पंक्ति में ख़बर का सार" aria-label="Summary line" defaultValue={a.dek} />
          <div className="tools" role="toolbar" aria-label="Formatting" lang="en">
            <button type="button" data-cmd="undo" title="Undo" aria-label="Undo"><Icon name="undo" /></button><button type="button" data-cmd="redo" title="Redo" aria-label="Redo"><Icon name="redo" /></button>
            <button type="button" data-cmd="bold"><b>Bold</b></button><Tools set={TOOLS} /><Menu label="More tools"><Tools set={MORE_TOOLS} /></Menu><button type="button" id="as-markdown" aria-pressed="false" title="Write with signs such as ## and **">Markdown</button>
          </div>
          <div className="tools" id="table-tools" role="toolbar" aria-label="Table" lang="en" hidden>{[["row+", "Add row"], ["col+", "Add column"], ["row-", "Remove row"], ["col-", "Remove column"], ["table-", "Remove table"]].map(([d, l]) => <button key={d} type="button" data-table={d}>{l}</button>)}</div>
          <div id="editor"></div>
          <div id="md" hidden><textarea id="markdown" rows={12} aria-label="Article body in Markdown" placeholder="यहां Markdown में लिखें।" spellCheck={false}></textarea>
            <details lang="en"><summary>Markdown signs</summary><dl className="signs">{[["## Heading", "Heading"], ["### Small heading", "Small heading"], ["**words**", "Bold"], ["*words*", "Italic"], ["- first", "List"], ["1. first", "Numbered list"], ["> words", "Quote"], ["[words](https://…)", "Link"], ["![what it shows](/media/12)", "Photo, easiest with the Photo button"], ["A YouTube address on its own line", "Video"], ["An empty line", "New paragraph"]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></details></div>
          <p id="count" className="soft" lang="en"></p>
        </section>
        <aside className="panel" aria-label="Before you publish">
          <section className="ready"><h2 id="ready-line"></h2><ul className="plain" data-ready></ul></section>
          <section>
            <div className="field"><span className="label">Cover photo</span><div id="cover">{a.cover_id ? <img src={`/media/${a.cover_id}`} alt="" /> : null}</div><div className="acts"><button type="button" className="quiet" id="pick-cover">{a.cover_id ? "Change photo" : "Add a photo"}</button><button type="button" className="quiet" id="drop-cover" hidden={!a.cover_id}>Remove</button></div></div>
            <Pick id="category" label="Section" lang="hi" value={a.category} options={cats.map((x) => [x.slug, x.name])} />
          </section>
          {items.length > 0 && <Box title="Sources and checks" open={close || !heads} note={close ? <span className="bad">Reword first</span> : doubts ? `${doubts} to check` : "All good"}>
            {k.similarity && <p className={forced ? "warn" : close ? "bad" : "good"}>{forced ? `Too close to a source. ${forcer || "An admin"} published it anyway on ${when(forced.at)}. These passages match:` : close ? "Too close to a source. It cannot be published until these passages are reworded." : "The wording is different enough from every source."}</p>}
            {k.tooClose && <ul lang="hi" id="close-list">{(k.passages?.length ? k.passages : [k.similarity.passage]).map((t: string) => <li key={t}>{t} <button type="button" className="quiet" data-find={t} lang="en">Show in text</button></li>)}</ul>}
            {!["published", "scheduled"].includes(a.status) && !k.cleared && hasAi() && <div id="reword-box" hidden={!k.tooClose}><button type="button" id="reword">Reword close passages</button><p className="soft">The AI rephrases only the passages that match a source, and keeps names, numbers and facts. It tries several times by itself, for up to four minutes. The old text stays under Older versions.</p></div>}
            {close && !live && (atLeast(u, "admin") ? <details id="anyway"><summary>Publish without rewording</summary>
              <p className="warn">The passages above match {k.similarity?.outlet ? <span lang="hi">{k.similarity.outlet}</span> : "a source"}. The publisher could object, or ask you to take the article down. Rewording first is safer.</p>
              <label className="toggle"><input type="checkbox" id="anyway-ok" /><span>I have read the passages above and want to publish them as they are.<span className="soft">Your name and the time are kept in the activity log. Auto-publish never does this.</span></span></label>
              <button type="button" className="danger" id="publish-anyway" disabled>Publish anyway</button></details> : <p className="soft">An admin can publish it without rewording.</p>)}
            {k.numbers?.length > 0 && <p className="warn">These numbers are in no report: {k.numbers.join(", ")}. Check each one.</p>}
            {extra.flags?.length > 0 && <p className="warn">Sensitive subject: {extra.flags.join(", ").replace(/_/g, " ")}.</p>}
            {extra.disagreements?.length > 0 && <><p><b>Reports disagree on</b></p><ul lang="hi">{extra.disagreements.map((d: string) => <li>{d}</li>)}</ul></>}
            {extra.unsupported?.length > 0 && <><p className="warn">The fact check questions these statements. Check each one.</p><ul lang="hi">{extra.unsupported.map((d: string) => <li key={d}>{d}</li>)}</ul></>}
            {extra.unchecked && <p className="warn">The fact check did not run. Compare every fact with the reports.</p>}
            {k.releaseOverlapPct >= 30 && <p className="warn">{k.releaseOverlapPct}% of phrases match the government release. This is allowed, but reads like a copy.</p>}
            {extra.single?.length > 0 && <><p><b>{extra.singleUsed ? "Only one outlet reported these, so they may appear only as a media report's claim" : "Left out, only one outlet reported it"}</b></p><ul lang="hi">{extra.single.map((d: string) => <li>{d}</li>)}</ul></>}
            <p><b>Reports this story was made from</b></p>
            <ul className="plain" lang="hi">{items.map((i) => <li><a href={i.url} target="_blank" rel="noopener noreferrer"><b>{i.outlet}</b> {i.title}</a></li>)}</ul>
            {k.cleared && <p className="soft">The text of these reports has been deleted, so the checks are from before that. Open the links to compare.</p>}
            {k.similarity && <p className="soft">Longest matching run: {k.similarity.longestRun} words. Overlap: {k.similarity.overlapPct}%.</p>}
            <button type="button" className="quiet" id="recheck">Save and check again</button>
            {a.origin === "ai" && ["draft", "review"].includes(a.status) && !k.cleared && <form method="post" action={`/workspace/edit/${a.id}/rewrite`}><button className="quiet" disabled={!hasAi()}>Write this story again</button><p className="soft">Reads every report again and makes a new draft, which can take a few minutes. This one moves to the archive.</p></form>}
          </Box>}
          {heads && <Box title="Headlines to choose from" open={!k.tooClose} note={Math.min(3, extra.headlines.length)}>
            {extra.headlines.slice(0, 3).map((h: string, i: number) => <div className="idea" key={i}><span className="soft">{["Sharp and direct", "Angle", "For search"][i]}</span><p lang="hi">{h}</p><button type="button" className="quiet" data-headline={h}>Use this</button></div>)}
          </Box>}
          <Box title="AI suggestions" note={<span id="tips-n"></span>} open={!items.length && !heads && !talk.length}>
            {hasAi() ? <>
              <p className="soft" id="tips-line" role="status"></p>
              <div id="tips"></div>
              <div className="acts"><button type="button" className="quiet" id="tips-now">Look now</button><button type="button" id="tips-all" hidden>Fill all empty fields</button></div>
              <label className="toggle"><input type="checkbox" id="tips-on" defaultChecked /><span>Suggest while I write<span className="soft">Nothing in the article changes until you press a button.</span></span></label>
              <details><summary>Ask for something else</summary><div className="asks"><button type="button" className="quiet" data-assist="headlines">Suggest headlines</button><button type="button" className="quiet" data-assist="summary">Suggest a summary and key points</button><button type="button" className="quiet" data-assist="search">Suggest tags and Google text</button></div>
              <div id="assist" role="status"></div></details>
              <p className="soft">While this is on, or when you press a button here, the text goes to {usesClaude(await settings()) ? "Claude, made by Anthropic" : !hasKey("gemini") ? "Cloudflare's AI" : "Google Gemini, and on its free plan Google may use it"}, so leave out anything confidential.</p></> : <p className="soft">Available once an AI key is set on the server.</p>}
          </Box>
          <Box title="Key points and tags">
            <div className="field"><label htmlFor="points">Key points, one per line</label><textarea id="points" lang="hi" rows={4} defaultValue={parseList(a.key_points).join("\n")} /><span className="soft">Shown in a box above the story.</span></div>
            <div className="field"><label htmlFor="tags">Tags, separated by commas</label><input id="tags" lang="hi" defaultValue={parseList(a.tags).join(", ")} /><span className="soft">Readers press a tag to see more on the subject.</span></div>
          </Box>
          <Box title="How it looks on Google">
            <div className="serp" lang="hi"><span id="s-url"></span><b id="s-title"></b><span id="s-desc"></span></div>
            <p className="soft">Left empty, Google gets your headline and summary line.</p>
            <div className="field"><label htmlFor="seo-title">Search title <output id="n-title"></output></label><input id="seo-title" lang="hi" defaultValue={a.seo_title} /></div>
            <div className="field"><label htmlFor="seo-desc">Search description <output id="n-desc"></output></label><textarea id="seo-desc" lang="hi" rows={3} defaultValue={a.seo_description} /></div>
            <div className="field"><label htmlFor="slug">Address</label><input id="slug" defaultValue={PLACEHOLDER.test(a.slug) ? "" : a.slug} placeholder={a.slug} disabled={!!a.published_at} /><span className="soft">{a.published_at ? "Fixed after first publishing, so links keep working." : "Short English words joined by hyphens. Left empty, it is made from the headline."}</span></div>
            <div className="field"><label htmlFor="keyword">What would people search for?</label><input id="keyword" lang="hi" /><span className="soft">Used only for the tips below.</span></div>
            <ul id="seo-checks" className="plain"></ul>
          </Box>
          <Box title={editor ? "Byline, series and ads" : "Series"}>
            {editor && (a.origin === "ai" ? <p className="soft">Byline: the news desk. AI drafts do not carry a person's name.</p> : <Pick id="author" label="Byline" value={a.author_id} options={[["", "News desk"], ...people.map((x): [number, string] => [x.id, x.name])]} />)}
            <Pick id="series" label="Series" lang="hi" value={a.series_id} options={[["", "None"], ...series.map((x): [number, string] => [x.id, x.title])]} />
            {editor && <><label className="toggle"><input type="checkbox" id="featured" defaultChecked={a.featured === 1} /><span>Lead story on the home page</span></label><label className="toggle"><input type="checkbox" id="no-ads" defaultChecked={!!a.no_ads} /><span>No ads on this article</span></label></>}
          </Box>
          <Box title="Team notes" open={talk.length > 0 && !items.length && !heads} note={talk.length || undefined}>
            <p className="soft">Readers never see these.</p>
            <ul className="plain talk" id="notes">{talk.map((n) => <li key={n.id}><b>{n.name ?? "Former member"}</b> <span className="soft">{when(n.created_at)}</span><p lang="hi">{n.body}</p></li>)}</ul>
            <div className="field"><label htmlFor="new-note">Add a note</label><textarea id="new-note" lang="hi" rows={2} maxLength={2000}></textarea></div><button type="button" className="quiet" id="add-note">Add note</button>
          </Box>
          {editor && live && <Box title="Correct a mistake"><div className="field"><label htmlFor="correction">What was wrong and what changed</label><textarea id="correction" lang="hi" rows={3}></textarea><span className="soft">Readers see this under the story. Fix the text itself too.</span></div><button type="button" className="quiet" id="add-correction">Add correction</button></Box>}
        </aside>
      </div>
      {editor && !live && <dialog id="d-publish"><form method="dialog"><h2>Publish this article</h2><button className="quiet">Keep writing</button></form>
        <div className="going"><div id="p-cover"></div><div><b id="p-title" lang="hi"></b><p className="soft" id="p-cat" lang="hi"></p></div></div>
        <ul className="plain" data-ready></ul>
        <p className="bad" id="p-err" role="alert"></p>
        <button type="button" id="publish-now">Publish now</button>
        <div className="field later"><label htmlFor="at">Or choose a time (this device's clock)</label><div><input id="at" type="datetime-local" /><button type="button" className="quiet" id="schedule">Schedule</button></div></div>
        {a.origin === "human" && a.author_id !== u.id && <details><summary>Not ready? Send it back to the writer</summary><div className="field"><label htmlFor="note">What should change</label><textarea id="note" rows={3}></textarea></div><button type="button" className="quiet" id="changes">Ask for changes</button></details>}
      </dialog>}
      <dialog id="d-preview" className="phone"><form method="dialog"><h2>On a phone</h2><button className="quiet">Close</button></form><iframe title="Mobile preview"></iframe></dialog>
      <dialog id="d-history"><form method="dialog"><h2>Older versions</h2><button className="quiet">Close</button></form><div className="hist"><ul className="plain" id="versions"></ul><div id="v-body" lang="hi"><p className="soft" lang="en">Choose a version to read it.</p></div></div></dialog>
      <dialog id="d-find"><form method="dialog"><h2>Add an “also read” link</h2><button className="quiet">Close</button></form><div className="field"><label htmlFor="find-q">Find a live article</label><input id="find-q" type="search" lang="hi" /></div><ul className="plain lines" id="find-list" lang="hi"></ul></dialog>
      <ImageDialog />
      <script src={asset("/js/editor.js")} defer></script>
    </Desk>,
  );
});
const ImageDialog = () => (
  <dialog id="d-image"><form method="dialog"><h2>Image</h2><button className="quiet">Close</button></form>
    <div id="img-pick"><label className="drop">Choose a photo from this device<input type="file" id="img-file" accept="image/jpeg,image/png,image/webp" /></label><div id="img-lib" className="lib"></div></div>
    <div id="img-edit" hidden>
      <canvas id="img-canvas"></canvas>
      <div className="tools"><button type="button" data-img="undo">Undo</button><button type="button" data-img="rotate">Rotate</button><button type="button" data-img="flip">Flip</button>
        <select id="img-ratio" aria-label="Crop"><option value="">Original shape</option><option value="1.7778">Crop 16:9</option><option value="1.3333">Crop 4:3</option><option value="1">Crop square</option></select>
        <label>Position <input type="range" id="img-pos" min="0" max="100" defaultValue="50" /></label><label>Brightness <input type="range" id="img-bright" min="60" max="140" defaultValue="100" /></label><label>Contrast <input type="range" id="img-contrast" min="60" max="140" defaultValue="100" /></label></div>
      <div className="field"><label htmlFor="img-alt">What the photo shows (for blind readers and search)</label><input id="img-alt" lang="hi" required /></div>
      <div className="field"><label htmlFor="img-credit">Credit</label><input id="img-credit" lang="hi" placeholder="फ़ोटो: नाम या संस्था" required /></div>
      <label className="toggle"><input type="checkbox" id="img-rights" /><span>We may use this photo. It was not taken from another news site.</span></label>
      <p><button type="button" id="img-save">Upload image</button> <button type="button" className="quiet" id="img-back">Back</button> <span id="img-err" className="bad" role="alert"></span></p>
    </div>
  </dialog>
);

/* ---------- article actions, as JSON ---------- */
const input = (b: any, a: Row, editor: boolean): ArticleInput => ({
  title: String(b.title ?? ""), dek: String(b.dek ?? ""), body: String(b.body ?? ""), key_points: Array.isArray(b.key_points) ? b.key_points.map(String) : [], category: String(b.category ?? a.category),
  series_id: Number(b.series_id) || null, cover_id: Number(b.cover_id) || null, tags: Array.isArray(b.tags) ? b.tags.map(String) : [], seo_title: String(b.seo_title ?? ""), seo_description: String(b.seo_description ?? ""), slug: String(b.slug ?? ""),
  author_id: a.origin === "ai" ? null : editor ? Number(b.author_id) || null : a.author_id, featured: editor ? !!b.featured : a.featured === 1, no_ads: editor ? !!b.no_ads : !!a.no_ads,
});
workspace.put("/workspace/api/:id", async (c) => {
  const u = c.get("user")!, a = await load(c), b = ((await c.req.json().catch(() => null)) ?? {}) as any;
  if (!a) return c.json({ error: "You cannot edit this article." }, 403);
  const i = input(b, a, atLeast(u, "editor"));
  if (!(await categories()).some((x) => x.slug === i.category)) return c.json({ error: "Choose a section." }, 400);
  if (i.cover_id && !(await one("select 1 from media where id=?", i.cover_id))) return c.json({ error: "That cover image was deleted." }, 400);
  if (i.series_id && !(await one("select 1 from series where id=?", i.series_id))) i.series_id = null;
  if (i.author_id && !(await one("select 1 from users where id=? and role<>'reader'", i.author_id))) i.author_id = null;
  if (a.status === "published") {
    if (!b.live) return c.json({ error: "This article is live. Use Update live article." }, 409);
    const why = await wouldBlock(a.id, i);
    if (why.length) return c.json({ error: why.join(" ") }, 422);
  }
  const v = await saveArticle(a.id, i, Number(b.version), u.id);
  if (v === null) return c.json({ error: "Someone else saved this article after you opened it. Copy your changes, then reload." }, 409);
  if (a.status === "published") await audit(u.id, "article.update_live", `article:${a.id}`);
  return c.json({ version: v, slug: (await one("select slug from articles where id=?", a.id))!.slug });
});
workspace.post("/workspace/edit/:id/rewrite", requireRole("editor"), async (c) => {
  const id = Number(c.req.param("id")), here = `/workspace/edit/${id}`;
  const u = c.get("user")!;
  later(`rewrite:${id}`, () => redraft(id, u.id), (why) => run("update articles set review_note=? where id=?", `Not written again: ${why}`, id));
  return go(c, here, "The AI is writing this story again. In a few minutes the new draft is under Review. If it does not work out, the reason appears here.");
});
workspace.post("/workspace/api/:id/:act", async (c) => {
  const u = c.get("user")!, a = await load(c), b = ((await c.req.json().catch(() => null)) ?? {}) as any, act = c.req.param("act"), editor = atLeast(u, "editor");
  if (!a) return c.json({ error: "You cannot edit this article." }, 403);
  const no = (error: string, s: 400 | 403 | 409 | 422 = 422) => c.json({ error }, s);
  // The action applies to the text the person is looking at, not to a newer one.
  if (["publish", "schedule", "submit"].includes(act) && Number(b.version) !== a.version) return no("This article changed since you opened it. Reload and look again.", 409);
  const set = async (status: string, note = "") => { await run("update articles set status=?,review_note=?,publish_at=null,updated_at=?,version=version+1 where id=?", status, note, now(), a.id); await audit(u.id, `article.${act}`, `article:${a.id}`, note); };
  if (act === "reword") {
    if (!hasAi()) return no("No AI key on the server yet.");
    if (Number(b.version) !== a.version) return no("This article changed since you opened it. Reload and look again.", 409);
    if (rewording.get(a.id) !== "") startReword(a.id, u.id);
    return c.json({ started: true });
  }
  if (act === "reworded") {
    const why = rewording.get(a.id); if (why === "") return c.json({ wait: true });
    rewording.delete(a.id);
    return c.json({ go: `/workspace/edit/${a.id}${why === undefined ? "" : why === DONE ? `?ok=${encodeURIComponent("The close passages were reworded. Read them once, then publish.")}` : `?err=${encodeURIComponent(why)}`}` });
  }
  if (act === "submit") {
    if (!["draft", "changes"].includes(a.status)) return no("This article is not a draft.", 409);
    const why = await blockers(a.id); if (why.length) return no(why.join(" "));
    await set("review"); return c.json({ go: "/workspace" });
  }
  if (act === "note") {
    const text = String(b.note ?? "").trim().slice(0, 2000); if (!text) return no("Write the note first.", 400);
    await run("insert into notes(article_id,user_id,body,created_at) values(?,?,?,?)", a.id, u.id, text, now());
    return c.json({ name: u.name, at: when(now()), body: text });
  }
  // Says who else has the article open, so two people do not write over each other.
  if (act === "here") {
    await run("insert into editing(article_id,user_id,at) values(?,?,?) on conflict(article_id,user_id) do update set at=excluded.at", a.id, u.id, now());
    await run("delete from editing where at<?", now() - 150e3);
    return c.json({ others: (await all("select u.name from editing e join users u on u.id=e.user_id where e.article_id=? and e.user_id<>?", a.id, u.id)).map((r) => r.name) });
  }
  if (act === "copy") {
    if (a.origin !== "human") return no("An AI draft cannot be copied, because its source checks would be lost.", 409);
    const id = await createArticle({ ...a, slug: "", key_points: parseList(a.key_points), tags: parseList(a.tags), no_ads: !!a.no_ads, featured: false, author_id: editor ? a.author_id : u.id } as any, { user_id: u.id });
    await audit(u.id, "article.copy", `article:${id}`, `from article:${a.id}`); return c.json({ go: `/workspace/edit/${id}` });
  }
  if (act === "assist") {
    const kind = String(b.kind), text = { title: String(b.title ?? "").slice(0, 300), dek: String(b.dek ?? "").slice(0, 500), body: String(b.body ?? "").slice(0, 60000) };
    if (kind === "all") {
      const auto = b.auto === true, cats = await categories();
      if (plain(text.body).length < 200) return no("Write at least 200 characters first, so there is something to go on.");
      if (await limited(`advise${auto ? "-auto" : ""}:${u.id}`, 30, 3600e3)) return c.json({ error: "That is 30 looks in an hour. Suggestions come back later.", rest: true }, 429);
      try { return c.json(await advise({ ...text, section: String(b.section ?? "") }, Array.isArray(b.want) ? b.want.map(String) : [], cats.map((x) => ({ slug: x.slug, name: x.name })), auto)); }
      catch (e) {
        if (!(e instanceof QuotaError)) return no("The AI could not read the article this time.");
        return c.json({ error: /^Half/.test(e.message) ? "Suggestions have paused, because half of today's AI limit is used and the news agent needs the rest. You can still press Look now." : `The AI limit is used up for now, so suggestions have paused.${atLeast(u, "admin") ? " You can choose another AI under News agent." : ""}`, rest: true }, 429);
      }
    }
    if (!canAssist(kind)) return no("Unknown suggestion.", 400);
    if (plain(text.body).length < 200) return no("Write at least 200 characters first, so there is something to go on.");
    if (await limited(`assist:${u.id}`, 30, 3600e3)) return no("That is 30 suggestions in an hour. Try again later.");
    try { return c.json(await assist(kind, text)); } catch (e) { return no((e as Error).message); }
  }
  if (act === "delete") {
    if (a.status === "published" || (!editor && a.status !== "draft")) return no("Unpublish the article before deleting it.", 409);
    await removeArticle(a.id);
    await audit(u.id, "article.delete", `article:${a.id}`, a.title); return c.json({ go: "/workspace" });
  }
  if (act === "restore") {
    if (a.status === "published") return no("Unpublish the article before restoring an older version.", 409);
    const v = await one("select snapshot from versions where id=? and article_id=?", Number(b.id) || 0, a.id); if (!v) return no("That version no longer exists.", 400);
    const s = JSON.parse(v.snapshot);
    await snapshot(a.id, u.id, "Before restoring an older version");
    await saveArticle(a.id, { ...a, ...s, key_points: parseList(s.key_points), tags: parseList(s.tags), no_ads: !!a.no_ads, featured: a.featured === 1, category: (await categories()).some((x) => x.slug === s.category) ? s.category : a.category } as any, a.version, u.id);
    await audit(u.id, "article.restore", `article:${a.id}`); return c.json({ go: `/workspace/edit/${a.id}` });
  }
  if (!editor) return no("Only editors can do this.", 403);
  if (act === "publish" && b.anyway) {
    if (!atLeast(u, "admin")) return no("Only an admin can publish wording that is too close to a source.", 403);
    if (a.status === "published") return no("This article is already live.", 409);
    // Saving raises the version, so the same number means the listed passages are still those of the text.
    if (Number(b.seen) !== a.version) return no("The text changed after these passages were listed. Press Save and check again, then read the new list.", 409);
    const why = await publishAnyway(a.id, u.id); return why.length ? no(why.join(" ")) : c.json({ go: `/news/${a.slug}` });
  }
  if (act === "publish") {
    const why = await publish(a.id, u.id); return why.length ? no(why.join(" ")) : c.json({ go: `/news/${a.slug}` });
  }
  if (act === "schedule") {
    const t = Number(b.at); if (!(t > now() + 60e3)) return no("Choose a time in the future.", 400);
    const why = await blockers(a.id); if (why.length) return no(why.join(" "));
    await run("update articles set status='scheduled',publish_at=?,reviewer_id=?,version=version+1 where id=?", t, u.id, a.id);
    await audit(u.id, "article.schedule", `article:${a.id}`, new Date(t).toISOString()); return c.json({ go: "/workspace/articles?status=scheduled" });
  }
  if (act === "changes") { if (!String(b.note ?? "").trim()) return no("Write a note so the writer knows what to change.", 400); await set("changes", String(b.note).slice(0, 2000)); return c.json({ go: "/workspace/articles?status=review" }); }
  if (act === "unpublish") { if (a.status !== "published") return no("This article is not published.", 409); await unpublish(a.id, u.id); return c.json({ go: `/workspace/edit/${a.id}` }); }
  if (act === "correction") {
    const n = String(b.note ?? "").trim().slice(0, 1000); if (!n || a.status !== "published") return no("Write what was corrected.", 400);
    await run("insert into corrections(article_id,note,user_id,created_at) values(?,?,?,?)", a.id, n, u.id, now());
    await run("update articles set updated_at=?,version=version+1 where id=?", now(), a.id);
    await audit(u.id, "article.correction", `article:${a.id}`, n); return c.json({ go: `/workspace/edit/${a.id}` });
  }
  return c.json({ error: "Unknown action." }, 400);
});
workspace.get("/workspace/api/:id/versions", async (c) => {
  const a = await load(c); if (!a) return c.json([], 403);
  const rows = await all("select v.id,v.label,v.created_at,v.snapshot,u.name from versions v left join users u on u.id=v.user_id where v.article_id=? order by v.id desc limit 60", a.id);
  return c.json(rows.map((r) => { const s = JSON.parse(r.snapshot); return { id: r.id, label: r.label || "Edited", by: r.name ?? "News agent", at: when(r.created_at), title: s.title, dek: s.dek, body: s.body }; }));
});
workspace.get("/workspace/preview/:id", async (c) => { const a = await load(c); return a ? articlePage(c, { ...a, published_at: a.published_at ?? now() }, true) : c.notFound(); });

workspace.get("/workspace/find.json", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 100), rows = q ? await search(q, 10) : await listPublished("1=1", [], 10);
  return c.json(rows.map((a) => ({ slug: a.slug, title: a.title, cat: a.cat_name })));
});

/* ---------- media ---------- */
workspace.get("/workspace/media.json", async (c) =>
  // A photo belongs to one article, so those of other articles are not offered.
  c.json(await all(`select id,alt,credit,width,height from media m where not exists(select 1 from articles a where a.id<>? and (a.cover_id=m.id or instr(a.body,'/media/'||m.id||'"')>0)) order by id desc limit 60`, Number(c.req.query("for")) || 0)));
workspace.post("/workspace/media", async (c) => {
  const u = c.get("user")!, b = await c.req.parseBody(), f = b.file;
  if (!(f instanceof File) || f.size > 4e6) return c.json({ error: "Choose an image under 4 MB." }, 400);
  const bytes = new Uint8Array(await f.arrayBuffer()), mime = sniff(bytes), alt = String(b.alt ?? "").trim().slice(0, 300), credit = String(b.credit ?? "").trim().slice(0, 200);
  if (!mime) return c.json({ error: "Use a JPEG, PNG or WebP image." }, 400);
  if (!alt || !credit || b.rights !== "1") return c.json({ error: "Add a description and credit, and confirm the rights." }, 400);
  const r = await run("insert into media(mime,bytes,width,height,size,alt,credit,name,user_id,created_at) values(?,?,?,?,?,?,?,?,?,?)", mime, bytes, Number(b.width) || null, Number(b.height) || null, f.size, alt, credit, f.name.slice(0, 120), u.id, now());
  await audit(u.id, "media.upload", `media:${r.id}`);
  return c.json({ id: r.id, alt });
});
workspace.get("/workspace/media", async (c) => {
  const u = c.get("user")!;
  const rows = await all("select m.id,m.alt,m.credit,m.width,m.height,m.size,(select count(*) from articles a where a.cover_id=m.id or a.body like '%/media/'||m.id||'\"%') used from media m order by m.id desc limit 200");
  return page(c, <Desk title="Media" path="/workspace/media" user={u} actions={<button type="button" id="upload">Upload image</button>} err={c.req.query("used") ? "This image is used in an article. Remove it there first." : undefined}>
      {rows.length ? <div className="lib big">{rows.map((m) => <figure><img src={`/media/${m.id}`} alt={m.alt} loading="lazy" /><figcaption lang="hi">{m.alt}<br /><span className="soft">{m.credit}. {m.width}×{m.height}, {Math.round(m.size / 1024)} KB. {m.used ? `Used in ${m.used}` : "Not used"}</span>
        {atLeast(u, "editor") && !m.used && <form method="post" action={`/workspace/media/${m.id}/delete`} lang="en"><button className="quiet danger">Delete</button></form>}</figcaption></figure>)}</div> : <p>No images yet. Upload photos you took or have the right to use.</p>}
      <ImageDialog /><script src={asset("/js/editor.js")} defer></script>
    </Desk>,
  );
});
workspace.post("/workspace/media/:id/delete", requireRole("editor"), async (c) => {
  const id = Number(c.req.param("id")) || 0;
  if (await one("select 1 from articles where cover_id=? or body like ?", id, `%/media/${id}"%`)) return c.redirect("/workspace/media?used=1", 303);
  await run("delete from media where id=?", id); await audit(c.get("user")!.id, "media.delete", `media:${id}`);
  return c.redirect("/workspace/media", 303);
});

/* ---------- series ---------- */
workspace.use("/workspace/series/*", requireRole("editor"));
workspace.get("/workspace/series", requireRole("editor"), async (c) => {
  const rows = await all("select s.*,(select count(*) from articles a where a.series_id=s.id) n from series s order by s.id desc");
  return page(c, <Desk title="Series" path="/workspace/series" user={c.get("user")!}>
      {rows.map((s) => <form className="card" method="post" action="/workspace/series"><input type="hidden" name="id" value={s.id} /><Field label="Title" name={`title`} value={s.title} required lang="hi" /><Field label="What it covers" name="description" value={s.description} lang="hi" /><p className="soft">{s.n} articles. Address: /series/{s.slug}</p><button className="quiet">Save</button></form>)}
      <form className="card" method="post" action="/workspace/series"><h2>New series</h2><Field label="Title" name="title" required lang="hi" /><Field label="What it covers" name="description" lang="hi" /><button>Create series</button></form>
    </Desk>,
  );
});
workspace.post("/workspace/series", requireRole("editor"), async (c) => {
  const b = await c.req.parseBody(), title = String(b.title ?? "").trim().slice(0, 120), d = String(b.description ?? "").trim().slice(0, 400), id = Number(b.id) || 0;
  if (title && id) await run("update series set title=?,description=? where id=?", title, d, id);
  else if (title) { let slug = slugify(title); if (await one("select 1 from series where slug=?", slug)) slug += `-${now().toString(36)}`; await run("insert into series(slug,title,description,created_at) values(?,?,?,?)", slug, title, d, now()); }
  await audit(c.get("user")!.id, id ? "series.update" : "series.create", "", title);
  return c.redirect("/workspace/series", 303);
});
