import { Hono, type Context } from "hono";
import { all, audit, categories, now, one, run, settings, type Row } from "../db.ts";
import type { Env } from "../types.ts";
import { atLeast, requireRole } from "../lib/auth.ts";
import { blockers, createArticle, fullArticle, publish, runChecks, saveArticle, snapshot, wouldBlock, type ArticleInput } from "../lib/content.ts";
import { parseList, slugify } from "../lib/text.ts";
import { articlePage } from "./public.tsx";
import { asset } from "../views/layout.tsx";
import { Desk, Field, STATUS, when } from "../views/admin-layout.tsx";
import { Pick } from "../views/form.tsx";
import { page } from "../views/render.ts";

export const workspace = new Hono<Env>();
workspace.use("/workspace/*", requireRole("writer"));
workspace.use("/workspace", requireRole("writer"));

/** Writers reach their own work until it is published. Editors reach everything. */
const mayEdit = (u: Row, a: Row) => atLeast(u, "editor") || (a.author_id === u.id && a.origin === "human" && ["draft", "review", "changes"].includes(a.status));
async function load(c: Context<Env>) {
  const a = await fullArticle("a.id=?", Number(c.req.param("id")) || 0);
  return a && mayEdit(c.get("user")!, a) ? a : null;
}

workspace.get("/workspace", async (c) => {
  const u = c.get("user")!, st = c.req.query("status") ?? "", q = (c.req.query("q") ?? "").trim();
  const where = ["1=1"], args: any[] = [];
  if (!atLeast(u, "editor")) { where.push("a.author_id=?"); args.push(u.id); }
  if (STATUS[st]) { where.push("a.status=?"); args.push(st); }
  if (q) { where.push("a.title like ?"); args.push(`%${q}%`); }
  const rows = await all(`select a.id,a.title,a.status,a.origin,a.updated_at,a.publish_at,a.is_sample,a.checks,c.name cat,u.name author from articles a join categories c on c.slug=a.category left join users u on u.id=a.author_id where ${where.join(" and ")} order by a.updated_at desc limit 100`, ...args);
  const counts = Object.fromEntries((await all(`select status,count(*) n from articles ${atLeast(u, "editor") ? "" : "where author_id=" + Number(u.id)} group by status`)).map((r) => [r.status, r.n]));
  const s = await settings();
  return page(c, <Desk title={st === "review" ? "Review" : "Articles"} path={st === "review" ? "/workspace?status=review" : "/workspace"} user={u} actions={<form method="post" action="/workspace/new"><button>New article</button></form>}>
      <div className="bar"><nav className="tabs"><a href="/workspace" aria-current={!st ? "page" : undefined}>All</a>{Object.entries(STATUS).map(([k, v]) => <a href={`/workspace?status=${k}`} aria-current={st === k ? "page" : undefined}>{v} <span className="soft">{counts[k] ?? 0}</span></a>)}</nav>
        <form><input type="search" name="q" defaultValue={q} placeholder="Find by headline" aria-label="Find by headline" />{st && <input type="hidden" name="status" value={st} />}</form></div>
      {rows.length ? <div className="scroll"><table><thead><tr><th>Headline</th><th>Status</th><th>Section</th><th>By</th><th>Changed</th></tr></thead><tbody>
        {rows.map((a) => { const k = JSON.parse(a.checks || "{}"); return <tr>
          <td lang="hi"><a href={`/workspace/edit/${a.id}`}><b>{a.title || "(No headline)"}</b></a>{a.is_sample ? <span className="chip">Sample</span> : null}{k.tooClose && <span className="chip bad">Too close to a source</span>}{k.numbers?.length > 0 && <span className="chip warn">Check numbers</span>}</td>
          <td>{STATUS[a.status]}{a.status === "scheduled" && <span className="soft"> {when(a.publish_at)}</span>}</td><td lang="hi">{a.cat}</td><td>{a.origin === "ai" ? "AI draft" : a.author ?? s.desk_name}</td><td>{when(a.updated_at)}</td></tr>; })}
      </tbody></table></div> : <p>{st === "review" ? "Nothing is waiting for review." : "No articles here yet."}</p>}
    </Desk>,
  );
});
workspace.post("/workspace/new", async (c) => {
  const u = c.get("user")!;
  const id = await createArticle({ title: "", category: (await categories())[0].slug, author_id: u.id, slug: `draft-${now().toString(36)}` }, { user_id: u.id });
  return c.redirect(`/workspace/edit/${id}`, 303);
});

workspace.get("/workspace/edit/:id", async (c) => {
  const u = c.get("user")!, a = await load(c);
  if (!a) return c.notFound();
  const editor = atLeast(u, "editor"), cats = await categories();
  const series = await all("select id,title from series order by id desc");
  const people = editor ? await all("select id,name from users where role<>'reader' and disabled=0 order by name") : [];
  const items = a.cluster_id && editor ? await all("select outlet,title,url,page_status from items where cluster_id=? order by outlet", a.cluster_id) : [];
  const k = a.cluster_id ? await runChecks(a.id) : {} as any;
  const extra = JSON.parse(a.checks || "{}");
  const state = { id: a.id, version: a.version, status: a.status, body: a.body, live: a.status === "published", cover: a.cover_id };
  return page(c, <Desk title="Edit article" path="/workspace" user={u} wide actions={<>
      <span id="saved" role="status" className="soft">{STATUS[a.status]}</span>
      <button type="button" className="quiet" id="focus">Focus</button><button type="button" className="quiet" id="history">History</button><button type="button" className="quiet" id="preview">Mobile preview</button>
      {a.status === "published" ? <><a className="button quiet" href={`/news/${a.slug}`} target="_blank">View</a><button type="button" id="update-live">Update live article</button></>
        : editor ? <button type="button" id="publish">Publish</button> : a.status === "review" ? <span>Waiting for review</span> : <button type="button" id="submit">Send for review</button>}
    </>}>
      {a.review_note && <p className="msg"><b>Note from review:</b> {a.review_note}</p>}
      <div className="composer" id="composer" data-state={JSON.stringify(state)}>
        <section className="write" lang="hi">
          <textarea id="title" rows={1} placeholder="शीर्षक" aria-label="Headline" defaultValue={a.title} />
          <textarea id="dek" rows={1} placeholder="एक पंक्ति में ख़बर का सार" aria-label="Summary line" defaultValue={a.dek} />
          <div className="tools" role="toolbar" aria-label="Formatting" lang="en">
            {[["undo", "Undo"], ["redo", "Redo"], ["bold", "Bold"], ["italic", "Italic"], ["h2", "Heading"], ["h3", "Subheading"], ["ul", "List"], ["quote", "Quote"], ["link", "Link"], ["image", "Image"]].map(([d, l]) => <button type="button" data-cmd={d}>{l}</button>)}
          </div>
          <div id="editor"></div>
        </section>
        <aside className="panel">
          {items.length > 0 && <details open><summary>Sources and checks</summary>
            <p className="soft">For editors only. Compare the facts with these reports.</p>
            <ul className="plain" lang="hi">{items.map((i) => <li><a href={i.url} target="_blank" rel="noopener noreferrer"><b>{i.outlet}</b> {i.title}</a></li>)}</ul>
            {k.similarity && <p className={k.tooClose ? "bad" : "good"}>{k.tooClose ? "Too close to a source. Publishing is blocked." : "Wording is different enough from every source."}<br /><span className="soft">Longest matching run: {k.similarity.longestRun} words. Overlap: {k.similarity.overlapPct}%.</span></p>}
            {k.tooClose && <blockquote lang="hi">{k.similarity.passage}<br /><span className="soft">{k.similarity.outlet}</span></blockquote>}
            {k.numbers?.length > 0 && <p className="warn">These numbers are in no report: {k.numbers.join(", ")}. Check each one.</p>}
            {extra.flags?.length > 0 && <p className="warn">Sensitive subject: {extra.flags.join(", ").replace(/_/g, " ")}.</p>}
            {extra.disagreements?.length > 0 && <><p><b>Reports disagree on</b></p><ul lang="hi">{extra.disagreements.map((d: string) => <li>{d}</li>)}</ul></>}
            {extra.single?.length > 0 && <><p><b>Left out, only one outlet reported it</b></p><ul lang="hi">{extra.single.map((d: string) => <li>{d}</li>)}</ul></>}
            <button type="button" className="quiet" id="recheck">Save and check again</button>
          </details>}
          <details open><summary>Article</summary>
            <Pick id="category" label="Section" lang="hi" value={a.category} options={cats.map((x) => [x.slug, x.name])} />
            {editor && (a.origin === "ai" ? <p className="soft">Byline: the news desk. AI drafts do not carry a person's name.</p> : <Pick id="author" label="Byline" value={a.author_id} options={[["", "News desk"], ...people.map((x): [number, string] => [x.id, x.name])]} />)}
            <Pick id="series" label="Series" lang="hi" value={a.series_id} options={[["", "None"], ...series.map((x): [number, string] => [x.id, x.title])]} />
            <div className="field"><label htmlFor="tags">Tags, separated by commas</label><input id="tags" lang="hi" defaultValue={parseList(a.tags).join(", ")} /></div>
            <div className="field"><label htmlFor="points">Key points, one per line</label><textarea id="points" lang="hi" rows={4} defaultValue={parseList(a.key_points).join("\n")} /></div>
            <div className="field"><span className="label">Cover image</span><div id="cover">{a.cover_id ? <img src={`/media/${a.cover_id}`} alt="" /> : null}</div><button type="button" className="quiet" id="pick-cover">Choose cover</button> <button type="button" className="quiet" id="drop-cover" hidden={!a.cover_id}>Remove</button></div>
            {editor && <><label className="toggle"><input type="checkbox" id="featured" defaultChecked={!!a.featured} /><span>Lead story on the home page</span></label><label className="toggle"><input type="checkbox" id="no-ads" defaultChecked={!!a.no_ads} /><span>No ads on this article</span></label></>}
          </details>
          <details open><summary>SEO</summary>
            <div className="field"><label htmlFor="keyword">Main search phrase</label><input id="keyword" lang="hi" /><span className="soft">Used only for the checks below.</span></div>
            <div className="field"><label htmlFor="seo-title">Search title <output id="n-title"></output></label><input id="seo-title" lang="hi" defaultValue={a.seo_title} /></div>
            <div className="field"><label htmlFor="seo-desc">Search description <output id="n-desc"></output></label><textarea id="seo-desc" lang="hi" rows={3} defaultValue={a.seo_description} /></div>
            <div className="field"><label htmlFor="slug">Address</label><input id="slug" defaultValue={a.slug} disabled={!!a.published_at} /><span className="soft">{a.published_at ? "Fixed after first publishing, so links keep working." : "Short English words joined by hyphens."}</span></div>
            <div className="serp" lang="hi"><span id="s-url"></span><b id="s-title"></b><span id="s-desc"></span></div>
            <ul id="seo-checks" className="plain"></ul>
          </details>
          {editor && a.status !== "published" && <details><summary>Review options</summary>
            <div className="field"><label htmlFor="at">Publish later (your device's time)</label><input id="at" type="datetime-local" /></div><button type="button" className="quiet" id="schedule">Schedule</button>
            {a.origin === "human" && <><div className="field"><label htmlFor="note">Note to the writer</label><textarea id="note" rows={3}></textarea></div><button type="button" className="quiet" id="changes">Ask for changes</button></>}
          </details>}
          {editor && a.status === "published" && <details><summary>Corrections</summary>
            <div className="field"><label htmlFor="correction">What was wrong and what changed (readers see this)</label><textarea id="correction" lang="hi" rows={3}></textarea></div><button type="button" className="quiet" id="add-correction">Add correction</button>
            <hr /><button type="button" className="quiet" id="unpublish">Unpublish</button></details>}
          {(editor || a.status === "draft") && a.status !== "published" && <details><summary>Delete</summary><p className="soft">Removes the article and its history for good.</p><button type="button" className="quiet danger" id="delete">Delete article</button></details>}
        </aside>
      </div>
      <dialog id="d-preview" className="phone"><form method="dialog"><button className="quiet">Close</button></form><iframe title="Mobile preview"></iframe></dialog>
      <dialog id="d-history"><form method="dialog"><h2>History</h2><button className="quiet">Close</button></form><div className="hist"><ul className="plain" id="versions"></ul><div id="v-body" lang="hi"><p className="soft">Choose a version to read it.</p></div></div></dialog>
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
  author_id: a.origin === "ai" ? null : editor ? Number(b.author_id) || null : a.author_id, featured: editor ? !!b.featured : !!a.featured, no_ads: editor ? !!b.no_ads : !!a.no_ads,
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
  if (i.featured) await run("update articles set featured=0 where id<>? and featured=1", a.id);
  if (a.status === "published") await audit(u.id, "article.update_live", `article:${a.id}`);
  return c.json({ version: v, slug: (await one("select slug from articles where id=?", a.id))!.slug });
});
workspace.post("/workspace/api/:id/:act", async (c) => {
  const u = c.get("user")!, a = await load(c), b = ((await c.req.json().catch(() => null)) ?? {}) as any, act = c.req.param("act"), editor = atLeast(u, "editor");
  if (!a) return c.json({ error: "You cannot edit this article." }, 403);
  const no = (error: string, s: 400 | 403 | 409 | 422 = 422) => c.json({ error }, s);
  // The action applies to the text the person is looking at, not to a newer one.
  if (["publish", "schedule", "submit"].includes(act) && Number(b.version) !== a.version) return no("This article changed since you opened it. Reload and look again.", 409);
  const set = async (status: string, note = "") => { await run("update articles set status=?,review_note=?,publish_at=null,updated_at=?,version=version+1 where id=?", status, note, now(), a.id); await audit(u.id, `article.${act}`, `article:${a.id}`, note); };
  if (act === "submit") {
    if (!["draft", "changes"].includes(a.status)) return no("This article is not a draft.", 409);
    const why = await blockers(a.id); if (why.length) return no(why.join(" "));
    await set("review"); return c.json({ go: "/workspace" });
  }
  if (act === "delete") {
    if (a.status === "published" || (!editor && a.status !== "draft")) return no("Unpublish the article before deleting it.", 409);
    await run("delete from article_fts where rowid=?", a.id);
    await run("update clusters set status='dismissed', article_id=null where article_id=?", a.id);
    for (const t of ["versions", "corrections", "bookmarks", "views"]) await run(`delete from ${t} where article_id=?`, a.id);
    await run("delete from articles where id=?", a.id);
    await audit(u.id, "article.delete", `article:${a.id}`, a.title); return c.json({ go: "/workspace" });
  }
  if (act === "restore") {
    if (a.status === "published") return no("Unpublish the article before restoring an older version.", 409);
    const v = await one("select snapshot from versions where id=? and article_id=?", Number(b.id) || 0, a.id); if (!v) return no("That version no longer exists.", 400);
    const s = JSON.parse(v.snapshot);
    await snapshot(a.id, u.id, "Before restoring an older version");
    await saveArticle(a.id, { ...a, ...s, key_points: parseList(s.key_points), tags: parseList(s.tags), no_ads: !!a.no_ads, featured: !!a.featured } as any, a.version, u.id);
    await audit(u.id, "article.restore", `article:${a.id}`); return c.json({ go: `/workspace/edit/${a.id}` });
  }
  if (!editor) return no("Only editors can do this.", 403);
  if (act === "publish") {
    const why = await publish(a.id, u.id); return why.length ? no(why.join(" ")) : c.json({ go: `/news/${a.slug}` });
  }
  if (act === "schedule") {
    const t = Number(b.at); if (!(t > now() + 60e3)) return no("Choose a time in the future.", 400);
    const why = await blockers(a.id); if (why.length) return no(why.join(" "));
    await run("update articles set status='scheduled',publish_at=?,reviewer_id=?,version=version+1 where id=?", t, u.id, a.id);
    await audit(u.id, "article.schedule", `article:${a.id}`, new Date(t).toISOString()); return c.json({ go: "/workspace?status=scheduled" });
  }
  if (act === "changes") { if (!String(b.note ?? "").trim()) return no("Write a note so the writer knows what to change.", 400); await set("changes", String(b.note).slice(0, 2000)); return c.json({ go: "/workspace?status=review" }); }
  if (act === "unpublish") { if (a.status !== "published") return no("This article is not published.", 409); await set("archived"); return c.json({ go: `/workspace/edit/${a.id}` }); }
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

/* ---------- media ---------- */
/** Reads the real type from the file itself, not from what the browser claims. */
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const s = String.fromCharCode(...b.slice(0, 12));
  return s.startsWith("RIFF") && s.endsWith("WEBP") ? "image/webp" : null;
}
workspace.get("/workspace/media.json", async (c) => c.json(await all("select id,alt,credit,width,height from media order by id desc limit 60")));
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
