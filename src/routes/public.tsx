import { Fragment } from "react";
import { Hono, type Context } from "hono";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card as Surface } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading as H } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { all, categories, now, one, run, settings, type Row } from "../db.ts";
import { config } from "../config.ts";
import type { Env } from "../types.ts";
import { countPublished, fullArticle, listPublished, search, trending } from "../lib/content.ts";
import { clientIp, limited, token, validEmail } from "../lib/auth.ts";
import { mailLayout, sendMail } from "../lib/email.ts";
import { clip, dateTimeHi, dayKey, parseList, plain, readMinutes, words } from "../lib/text.ts";
import { Area, Field, Pick, Submit, Trap } from "../views/form.tsx";
import { Icon } from "../views/icons.tsx";
import { Ad, Card, Cover, Heading, Page, Pager, Raw, Time } from "../views/layout.tsx";
import { page } from "../views/render.ts";
import { breadcrumbs, itemList, newsArticle, organization, person, website } from "../views/schema.ts";

export const pub = new Hono<Env>();
const PER = 20;
const pageNo = (c: any) => Math.min(500, Math.max(1, parseInt(c.req.query("page") ?? "1") || 1));
const paged = (base: string, page: number) => (page > 1 ? `${base}?page=${page}` : base);

pub.get("/", async (c) => {
  const user = c.get("user");
  const cats = await categories();
  const pinned = await listPublished("a.featured=1", [], 1);
  const recent = await listPublished("1=1", [], 13);
  const lead = pinned[0] ?? recent[0];
  const rest = recent.filter((a) => a.id !== lead?.id), second = rest.slice(0, 2), rail = rest.slice(2, 11);
  const used = new Set([lead, ...second].map((a) => a?.id));
  const hot = (await trending(7)).filter((a) => a.id !== lead?.id).slice(0, 6);
  const blocks: { cat: Row; items: Row[] }[] = [];
  for (const cat of cats) {
    const items = (await listPublished("a.category=?", [cat.slug], 8)).filter((a) => !used.has(a.id)).slice(0, 5);
    if (items.length) blocks.push({ cat, items });
  }
  const big = blocks.filter((b) => b.items.length >= 3), small = blocks.filter((b) => b.items.length < 3);
  const name = (await settings()).site_name;
  return page(c, <Page title={name} path="/" user={user} ads={!!lead} jsonLd={[await website(), await organization(), itemList(recent)]}>
      <h1 className="hide">{name}</h1>
      {recent.some((a) => a.is_sample) && <p className="sample">साइट अभी तैयार हो रही है। यहां नमूना लेख दिख रहे हैं।</p>}
      {lead ? (
        <div className="hero">
          <div><Card a={lead} size="lead" level={2} />{second.length > 0 && <div className="pair">{second.map((a) => <Card key={a.id} a={a} />)}</div>}</div>
          {rail.length > 0 && <section className="rail"><Heading href="/latest">ताज़ा ख़बरें</Heading>{rail.map((a) => <Card key={a.id} a={a} size="text" />)}</section>}
        </div>
      ) : <EmptyState headingLevel={2} title="पहली ख़बर जल्द यहां दिखेगी" description="तब तक न्यूज़लेटर से जुड़ें। छपते ही आपको पता चल जाएगा।" />}
      <Ad slot="home" user={user} />
      {hot.length > 2 && <section className="hot"><Heading href="/trending">सबसे ज़्यादा पढ़ी गईं</Heading><ol>{hot.map((a) => <li key={a.id}><Card a={a} size="text" /></li>)}</ol></section>}
      {big.map(({ cat, items }) => (
        <section key={cat.slug}>
          <Heading href={`/${cat.slug}`}>{cat.name}</Heading>
          <div className="block-in"><Card a={items[0]} cat={false} /><div className="block-list">{items.slice(1).map((a) => <Card key={a.id} a={a} size="row" cat={false} />)}</div></div>
        </section>
      ))}
      {small.length > 0 && <div className="grid">{small.map(({ cat, items }) => (
        <section key={cat.slug}><Heading href={`/${cat.slug}`}>{cat.name}</Heading><Card a={items[0]} cat={false} />{items.slice(1).map((a) => <Card key={a.id} a={a} size="text" cat={false} />)}</section>
      ))}</div>}
    </Page>,
  );
});

const List = ({ items, cat, user }: { items: Row[]; cat?: boolean; user: Row | null }) => (
  <div className="list">{items.map((a, i) => <Fragment key={a.id}><Card a={a} size="row" level={2} cat={cat} />{i === 5 && items.length > 8 && <Ad slot="feed" user={user} />}</Fragment>)}</div>
);

async function listing(c: any, o: { base: string; title: string; intro?: string; where?: string; args?: any[]; section?: string; jsonLd?: object[]; extra?: any; cat?: boolean }) {
  const at = pageNo(c);
  const items = await listPublished(o.where, o.args, PER + 1, (at - 1) * PER);
  if (at > 1 && !items.length) return c.notFound();
  const more = items.length > PER;
  const shown = items.slice(0, PER);
  return page(c, <Page title={at > 1 ? `${o.title}, पन्ना ${at}` : o.title} description={o.intro} path={paged(o.base, at)} user={c.get("user")} section={o.section} ads={shown.length > 3} noindex={!shown.length}
      prev={at > 1 ? paged(o.base, at - 1) : undefined} next={more ? paged(o.base, at + 1) : undefined}
      jsonLd={[breadcrumbs([[o.title, o.base]]), itemList(shown), ...(o.jsonLd ?? [])]}>
      <Heading h1>{o.title}</Heading>
      {o.intro && <p className="lede">{o.intro}</p>}
      {o.extra}
      {shown.length ? <List items={shown} cat={o.cat} user={c.get("user")} /> : <EmptyState headingLevel={2} title="यहां अभी कोई ख़बर नहीं है" actions={<Button label="ताज़ा ख़बरें देखें" href="/latest" />} />}
      <Pager base={o.base} page={at} more={more} />
    </Page>,
  );
}

pub.get("/latest", (c) => listing(c, { base: "/latest", title: "ताज़ा ख़बरें", intro: "सबसे नई ख़बरें, समय के क्रम में।" }));
pub.get("/trending", async (c) => {
  const items = await trending(20);
  return page(c, <Page title="ट्रेंडिंग ख़बरें" description="पिछले तीन दिनों में सबसे ज़्यादा पढ़ी गई ख़बरें।" path="/trending" user={c.get("user")} ads={items.length > 3} jsonLd={[breadcrumbs([["ट्रेंडिंग", "/trending"]]), itemList(items)]}>
      <Heading h1>ट्रेंडिंग</Heading>
      <p className="lede">पिछले तीन दिनों में सबसे ज़्यादा पढ़ी गई ख़बरें।</p>
      <ol className="rank">{items.map((a) => <li key={a.id}><Card a={a} size="row" level={2} /></li>)}</ol>
    </Page>,
  );
});
pub.get("/tag/:tag", (c) => {
  const t = c.req.param("tag").slice(0, 80);
  return listing(c, { base: `/tag/${encodeURIComponent(t)}`, title: t, where: "exists(select 1 from json_each(a.tags) where value=?)", args: [t] });
});
pub.get("/series", async (c) => {
  const list = await all("select s.*,(select count(*) from articles a where a.series_id=s.id and a.status='published') n from series s order by s.id desc");
  return page(c, <Page title="सीरीज़" description="एक विषय पर कई हिस्सों में पूरी जानकारी।" path="/series" user={c.get("user")} noindex={!list.some((s) => s.n)}>
      <Heading h1>सीरीज़</Heading><p className="lede">एक विषय पर कई हिस्सों में पूरी जानकारी।</p>
      <div className="grid">{list.filter((s) => s.n).map((s) => <Surface key={s.id} className="series" padding={6}><H level={2}><a href={`/series/${s.slug}`}>{s.title}</a></H><Text as="p" color="secondary">{s.description}</Text><Badge label={`${s.n} ख़बरें`} /></Surface>)}</div>
    </Page>,
  );
});
pub.get("/series/:slug", async (c) => {
  const s = await one("select * from series where slug=?", c.req.param("slug"));
  return s ? listing(c, { base: `/series/${s.slug}`, title: s.title, intro: s.description, where: "a.series_id=?", args: [s.id] }) : c.notFound();
});
pub.get("/author/:slug", async (c) => {
  const slug = c.req.param("slug"), s = await settings();
  if (slug === "desk") return listing(c, { base: "/author/desk", title: s.desk_name, intro: `${s.site_name} की डेस्क। ख़बरें कैसे तैयार होती हैं, यह संपादकीय नीति में लिखा है।`, where: "a.author_id is null", extra: <Button label="संपादकीय नीति पढ़ें" href="/editorial-policy" /> });
  const u = await one("select id,name,slug,bio from users where slug=? and role<>'reader'", slug);
  return u && (await countPublished("a.author_id=?", [u.id])) ? listing(c, { base: `/author/${u.slug}`, title: u.name, intro: u.bio, where: "a.author_id=?", args: [u.id], jsonLd: [person(u)] }) : c.notFound();
});

pub.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 100), at = pageNo(c);
  const items = q ? await search(q, PER + 1, (at - 1) * PER) : [];
  return page(c, <Page title={q ? `खोज: ${q}` : "खोजें"} path="/search" user={c.get("user")} noindex>
      <Heading h1>खोजें</Heading>
      <form className="searchbar" action="/search" role="search"><input type="search" name="q" defaultValue={q} aria-label="क्या खोजना है" placeholder="जैसे: मानसून, यूपीआई, संसद" autoFocus={!q} /><Submit label="खोजें" /></form>
      {q && (items.length ? <List items={items.slice(0, PER)} user={c.get("user")} /> : <EmptyState headingLevel={2} title={`“${q}” के लिए कुछ नहीं मिला`} description="कम शब्द लिखें या दूसरी वर्तनी आज़माएं।" />)}
      <Pager base={`/search?q=${encodeURIComponent(q)}`} page={at} more={items.length > PER} />
    </Page>,
  );
});

pub.get("/news/:slug", async (c) => {
  const a = await fullArticle("a.slug=? and a.status='published'", c.req.param("slug"));
  return a ? articlePage(c, a) : c.notFound();
});

/** Also used for previews in the workspace, so editors see exactly what readers get. */
export async function articlePage(c: Context<Env>, a: Row, preview = false) {
  const user = c.get("user"), s = await settings();
  const points = parseList(a.key_points), tags = parseList(a.tags);
  const corrections = await all("select note,created_at from corrections where article_id=? order by id", a.id);
  const saved = user && (await one("select 1 from bookmarks where user_id=? and article_id=?", user.id, a.id));
  const reviewer = a.reviewer_id && a.reviewer_id !== a.author_id ? await one("select name from users where id=?", a.reviewer_id) : null;
  const inSeries = a.series_id ? await listPublished("a.series_id=? and a.id<>?", [a.series_id, a.id], 4) : [];
  const related = await listPublished("a.id<>? and (a.category=? or exists(select 1 from json_each(a.tags) x join json_each(?) y on x.value=y.value))", [a.id, a.category, a.tags], 3);
  if (related.length < 3) for (const r of await listPublished("a.id<>?", [a.id], 6)) if (related.length < 3 && !related.some((x) => x.id === r.id)) related.push(r);
  const shown = [a.id, ...related.map((x) => x.id)];
  const latest = await listPublished(`a.id not in (${shown.map(() => "?").join(",")})`, shown, 6);
  const outlets = s.show_sources === "1" && a.cluster_id ? await all("select outlet, min(url) url from items where cluster_id=? group by outlet", a.cluster_id) : [];
  const url = `${config.siteUrl}/news/${a.slug}`;
  const updated = a.updated_at - a.published_at > 5 * 60e3;
  // The ad sits after the fourth paragraph of longer articles only, never inside a list or quote.
  const ps = [...a.body.matchAll(/<\/p>(?=<(p|h2))/g)];
  const cut = words(plain(a.body)).length > 220 && ps.length > 5 ? ps[3].index! + 4 : a.body.length;
  const ads = !a.no_ads && !preview;
  return page(c, <Page title={a.title} description={a.seo_description || a.dek || clip(plain(a.body), 155)} path={`/news/${a.slug}`} user={user} type="article" article={a} section={a.category} ads={ads} noindex={preview}
      image={a.cover_id ? `/media/${a.cover_id}` : undefined} jsonLd={[await newsArticle(a), breadcrumbs([[a.cat_name, `/${a.category}`], [a.title, `/news/${a.slug}`]])]}>
      <div className="with-side"><article className="story">
        <header>
          <a className="cat" href={`/${a.category}`}>{a.cat_name}</a>
          <H level={1} type="display-2" textWrap="pretty">{a.title}</H>
          {a.dek && <p className="dek">{a.dek}</p>}
          <div className="byline">
            <a href={`/author/${a.author_slug ?? "desk"}`} rel="author">{a.author_name ?? s.desk_name}</a>
            <time dateTime={new Date(a.published_at).toISOString()}>{dateTimeHi(a.published_at)}</time>
            {updated && <span>अपडेट: <time dateTime={new Date(a.updated_at).toISOString()}>{dateTimeHi(a.updated_at)}</time></span>}
            <span>{readMinutes(a.body)} मिनट में पढ़ें</span>
          </div>
        </header>
        {a.cover_id ? <figure><Cover a={a} eager />{(a.cover_credit || a.cover_alt) && <figcaption>{a.cover_alt}{a.cover_credit && ` (${a.cover_credit})`}</figcaption>}</figure> : null}
        <div className="read">
          {a.is_sample ? <Banner status="info" title="यह साइट दिखाने के लिए रखा गया नमूना लेख है।" /> : null}
          {s.show_ai_label === "1" && a.origin === "ai" && <Banner status="info" title="यह ख़बर AI की मदद से तैयार की गई है।" description={<a href="/editorial-policy">हम AI का इस्तेमाल कैसे करते हैं</a>} />}
          {points.length > 0 && <section className="points"><H level={2}>मुख्य बातें</H><ul>{points.map((p) => <li key={p}>{p}</li>)}</ul></section>}
          <Raw className="body" html={a.body.slice(0, cut)} />
          {ads && cut < a.body.length && <Ad slot="article" user={user} />}
          {cut < a.body.length && <Raw className="body" html={a.body.slice(cut)} />}
          {corrections.length > 0 && <section className="note" id="corrections"><H level={2}>भूल सुधार</H>{corrections.map((x, i) => <p key={i}>{dateTimeHi(x.created_at)}: {x.note}</p>)}</section>}
          {outlets.length > 0 && <p className="small">इन संस्थानों की रिपोर्टों के तथ्यों पर आधारित: {outlets.map((o, i) => <Fragment key={o.outlet}>{i > 0 && ", "}<a href={o.url} rel="noopener nofollow">{o.outlet}</a></Fragment>)}</p>}
          {tags.length > 0 && <div className="tags">{tags.map((t) => <Token key={t} size="lg" label={t} href={`/tag/${encodeURIComponent(t)}`} />)}</div>}
          <div className="actions">
            <button type="button" className="act main" data-save={a.id} aria-pressed={saved ? "true" : "false"}><Icon name="save" /><span>{saved ? "सहेजी गई" : "बाद के लिए सहेजें"}</span></button>
            <a className="act" href={`https://wa.me/?text=${encodeURIComponent(`${a.title}\n${url}`)}`} rel="noopener" target="_blank"><Icon name="send" /><span>WhatsApp पर भेजें</span></a>
            <a className="act" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(a.title)}&url=${encodeURIComponent(url)}`} rel="noopener" target="_blank"><span>X पर शेयर करें</span></a>
            <button type="button" className="act" data-copy={url}><Icon name="link" /><span>लिंक कॉपी करें</span></button>
          </div>
          <p className="small after">{reviewer && <span>संपादन: {reviewer.name}</span>}<a href="/editorial-policy">हम ख़बरें कैसे तैयार करते हैं</a><a href={`/contact?topic=correction&about=${encodeURIComponent(a.slug)}`}>ग़लती दिखी? हमें बताएं</a></p>
          {inSeries.length > 0 && <section className="in-series"><H level={2}><a href={`/series/${a.series_slug}`}>सीरीज़: {a.series_title}</a></H>{inSeries.map((x) => <Card key={x.id} a={x} size="text" />)}</section>}
        </div>
      </article>
      {latest.length > 0 && <aside className="rail"><Heading href="/latest">ताज़ा ख़बरें</Heading>{latest.map((x) => <Card key={x.id} a={x} size="text" />)}</aside>}
      </div>
      {ads && <Ad slot="end" user={user} />}
      {related.length > 0 && <section><Heading>यह भी पढ़ें</Heading><div className="grid">{related.map((x) => <Card key={x.id} a={x} />)}</div></section>}
    </Page>,
  );
}

/* ---------- reads, bookmarks, newsletter, contact ---------- */
pub.post("/api/view", async (c) => {
  if ((await limited(`view:${clientIp(c)}`, 60, 60e3)) || /bot|crawl|spider|headless/i.test(c.req.header("user-agent") ?? "bot")) return c.body(null, 204);
  const b = ((await c.req.json().catch(() => null)) ?? {}) as any;
  const path = String(b.path ?? "").slice(0, 200), ref = /^[a-z0-9.-]{3,100}$/i.test(b.ref ?? "") ? String(b.ref).toLowerCase().replace(/^www\./, "") : "";
  const day = dayKey();
  const id = Number(b.article) || 0;
  if (id && (await one("select 1 from articles where id=? and slug=? and status='published'", id, path.replace("/news/", "")))) {
    await run("insert into views(day,article_id,count) values(?,?,1) on conflict(day,article_id) do update set count=count+1", day, id);
  } else if (!["/", "/latest", "/trending", "/series", "/search", ...(await categories()).map((x) => `/${x.slug}`)].includes(path)) return c.body(null, 204);
  await run("insert into page_views(day,path,referrer,count) values(?,?,?,1) on conflict(day,path,referrer) do update set count=count+1", day, path, ref);
  return c.body(null, 204);
});
pub.get("/api/cards", async (c) => {
  const ids = (c.req.query("ids") ?? "").split(",").map(Number).filter((n) => n > 0).slice(0, 100);
  const items = ids.length ? await listPublished(`a.id in (${ids.map(() => "?").join(",")})`, ids, 100) : [];
  return page(c, <div className="list">{items.map((a) => <Card key={a.id} a={a} size="row" level={2} />)}</div>);
});
const save = (uid: number, id: number) => run("insert or ignore into bookmarks(user_id,article_id,created_at) select ?,id,? from articles where id=? and status='published'", uid, now(), id);
pub.post("/api/bookmarks", async (c) => {
  const u = c.get("user"); if (!u) return c.json({ ok: false }, 401);
  const b = ((await c.req.json().catch(() => null)) ?? {}) as any;
  if (b.on) await save(u.id, Number(b.id) || 0); else await run("delete from bookmarks where user_id=? and article_id=?", u.id, Number(b.id) || 0);
  return c.json({ ok: true });
});
pub.post("/api/bookmarks/import", async (c) => {
  const u = c.get("user"); if (!u) return c.json({ ok: false }, 401);
  const b = ((await c.req.json().catch(() => null)) ?? {}) as any;
  for (const id of (Array.isArray(b.ids) ? b.ids : []).slice(0, 200)) await save(u.id, Number(id) || 0);
  return c.json({ ok: true });
});
pub.get("/bookmarks", async (c) => {
  const u = c.get("user");
  const items = u ? await listPublished("a.id in (select article_id from bookmarks where user_id=?)", [u.id], 200) : [];
  return page(c, <Page title="सहेजी ख़बरें" path="/bookmarks" user={u} noindex>
      <Heading h1>सहेजी ख़बरें</Heading>
      {!u && <p className="lede">ये ख़बरें इसी ब्राउज़र में सहेजी हैं। हर डिवाइस पर पाने के लिए <a href="/login?next=/bookmarks"><u>लॉग इन करें</u></a>।</p>}
      <div id="local-saved">{items.length ? <List items={items} user={u} /> : <EmptyState headingLevel={2} title="अभी कुछ सहेजा नहीं है" description="किसी ख़बर के नीचे “बाद के लिए सहेजें” दबाएं।" actions={<Button label="ताज़ा ख़बरें देखें" href="/latest" />} />}</div>
    </Page>,
  );
});

const Note = async ({ title, user, path, children }: any) => <Page title={title} path={path} user={user} noindex><Heading h1>{title}</Heading><div className="prose">{children}</div></Page>;

export async function subscribe(email: string, site: string) {
  const old = await one("select * from subscribers where email=?", email);
  if (old?.status === "active") return;
  const t = old?.token ?? token();
  if (old) await run("update subscribers set status='pending' where id=?", old.id);
  else await run("insert into subscribers(email,token,created_at) values(?,?,?)", email, t, now());
  const link = `${config.siteUrl}/newsletter/confirm/${t}`;
  await sendMail(email, `${site}: ईमेल की पुष्टि करें`, mailLayout(site, `<p>न्यूज़लेटर पाने के लिए नीचे दबाएं।</p><p><a href="${link}">हां, मुझे न्यूज़लेटर भेजें</a></p><p>अगर आपने यह नहीं मांगा, तो इस ईमेल को छोड़ दें।</p>`), { secret: link });
}
pub.post("/newsletter", async (c) => {
  const b = await c.req.parseBody(), email = String(b.email ?? "").trim().toLowerCase(), s = await settings();
  const ok = validEmail(email);
  if (ok && !b.website && !(await limited(`nl:${clientIp(c)}`, 5, 3600e3))) await subscribe(email, s.site_name);
  return page(c, <Note title={ok ? "अपना ईमेल देखें" : "ईमेल सही नहीं है"} user={c.get("user")} path="/newsletter"><p>{ok ? "हमने एक पुष्टि का लिंक भेजा है। उसे दबाते ही न्यूज़लेटर शुरू हो जाएगा।" : "पता जांचकर दोबारा लिखें, जैसे naam@example.com"}</p></Note>, ok ? 200 : 400);
});
// Links in email open a page with a button, because mail scanners follow links by themselves.
for (const [act, title, btn, done, sql] of [
  ["confirm", "न्यूज़लेटर शुरू करें", "हां, शुरू करें", "न्यूज़लेटर शुरू हो गया।", "update subscribers set status='active', confirmed_at=? where token=?"],
  ["unsubscribe", "न्यूज़लेटर बंद करें", "हां, बंद करें", "न्यूज़लेटर बंद हो गया। अब कोई ईमेल नहीं आएगा।", "update subscribers set status='unsubscribed', confirmed_at=? where token=?"],
]) {
  pub.get(`/newsletter/${act}/:t`, (c) => page(c, <Note title={title} user={c.get("user")} path={`/newsletter/${act}`}><form method="post"><Submit label={btn} /></form></Note>));
  pub.post(`/newsletter/${act}/:t`, async (c) => {
    const r = await run(sql, now(), c.req.param("t") ?? "");
    return r.changes ? page(c, <Note title={title} user={c.get("user")} path={`/newsletter/${act}`}><p>{done}</p></Note>) : c.notFound();
  });
}

pub.get("/contact", async (c) => {
  const s = await settings(), sent = c.req.query("sent"), topic = c.req.query("topic"), about = (c.req.query("about") ?? "").slice(0, 100);
  return page(c, <Page title="संपर्क" path="/contact" user={c.get("user")}>
      <Heading h1>संपर्क</Heading>
      {sent && <Banner status="success" title="आपका संदेश मिल गया। संपादकीय टीम इसे पढ़ेगी।" />}
      <form className="form" method="post" action="/contact">
        <Field label="नाम" name="name" required maxLength={100} autoComplete="name" />
        <Field label="ईमेल" name="email" type="email" required autoComplete="email" />
        <Pick label="विषय" name="topic" value={topic === "correction" ? topic : "general"} options={[["general", "सामान्य"], ["correction", "ख़बर में ग़लती"], ["copyright", "कॉपीराइट"], ["grievance", "शिकायत"]]} />
        <Area label="संदेश" name="body" rows={6} required value={about ? `ख़बर: ${config.siteUrl}/news/${about}\n\n` : ""} />
        <Trap />
        <Submit label="संदेश भेजें" />
      </form>
      <div className="prose">
        {s.contact_email && <p>ईमेल: <a href={`mailto:${s.contact_email}`}>{s.contact_email}</a></p>}
        {s.publisher_name && <p>प्रकाशक: {s.publisher_name}{s.publisher_address && `, ${s.publisher_address}`}</p>}
        {s.grievance_name && <p>शिकायत अधिकारी: {s.grievance_name}{s.grievance_email && <>, <a href={`mailto:${s.grievance_email}`}>{s.grievance_email}</a></>}</p>}
      </div>
    </Page>,
  );
});
pub.post("/contact", async (c) => {
  const b = await c.req.parseBody(), g = (k: string, n: number) => String(b[k] ?? "").trim().slice(0, n);
  if (!b.website && g("name", 100) && validEmail(g("email", 200)) && g("body", 5000) && !(await limited(`contact:${clientIp(c)}`, 5, 3600e3)))
    await run("insert into messages(name,email,topic,body,created_at) values(?,?,?,?,?)", g("name", 100), g("email", 200), ["correction", "copyright", "grievance"].includes(g("topic", 20)) ? g("topic", 20) : "general", g("body", 5000), now());
  return c.redirect("/contact?sent=1", 303);
});

pub.get("/corrections", async (c) => {
  const list = await all("select x.note,x.created_at,a.title,a.slug from corrections x join articles a on a.id=x.article_id where a.status='published' order by x.id desc limit 100");
  return page(c, <Page title="भूल सुधार" description="प्रकाशित ख़बरों में किए गए सुधार।" path="/corrections" user={c.get("user")}>
      <Heading h1>भूल सुधार</Heading>
      <div className="prose"><p>तथ्य की ग़लती मिलने पर हम ख़बर ठीक करते हैं और बदलाव यहां और ख़बर के नीचे लिखते हैं। <a href="/contact?topic=correction">ग़लती बताएं</a></p>
        {list.length ? list.map((x, i) => <Fragment key={i}><h2><a href={`/news/${x.slug}`}>{x.title}</a></h2><p>{x.note}<br /><span className="small"><Time t={x.created_at} /></span></p></Fragment>) : <p>अब तक कोई सुधार दर्ज नहीं है।</p>}</div>
    </Page>,
  );
});

const INFO: Record<string, { title: string; body: (s: Record<string, string>) => any }> = {
  about: { title: "हमारे बारे में", body: (s) => <>
    <p>{s.site_name} हिंदी की समाचार वेबसाइट है। हम देश, दुनिया, राजनीति, कारोबार, खेल, मनोरंजन, टेक, शिक्षा और सेहत की ख़बरें आसान भाषा में देते हैं।</p>
    <h2>हम क्या करते हैं</h2><p>एक ही घटना पर कई जगह छपी जानकारी को मिलाकर देखते हैं और ज़रूरी तथ्य एक जगह, साफ़ हिंदी में रखते हैं। इसमें AI की मदद ली जाती है। पूरा तरीका <a href="/editorial-policy">संपादकीय नीति</a> में लिखा है।</p>
    {s.publisher_name && <><h2>प्रकाशक</h2><p>{s.publisher_name}{s.publisher_address && <><br />{s.publisher_address}</>}</p></>}
    <h2>संपर्क</h2><p>सुझाव, शिकायत या सुधार के लिए <a href="/contact">हमें लिखें</a>।</p></> },
  "editorial-policy": { title: "संपादकीय नीति", body: (s) => <>
    <h2>ख़बर कैसे बनती है</h2>
    <p>हमारी कई ख़बरें AI की मदद से तैयार होती हैं। सॉफ़्टवेयर अलग-अलग समाचार संस्थानों की सार्वजनिक फ़ीड पढ़ता है और एक ही घटना की रिपोर्टों को साथ रखता है। AI उनमें से वे तथ्य चुनता है जो एक से ज़्यादा संस्थानों ने बताए हैं और उनके आधार पर नया मसौदा लिखता है।</p>
    <p>ऐसी ख़बरें {s.desk_name} के नाम से छपती हैं। इनमें घटनास्थल से हमारी अपनी रिपोर्टिंग नहीं होती। किसी पत्रकार का नाम तभी आता है जब लेख उसी ने लिखा हो।</p>
    <h2>जांच</h2>
    {s.autopublish === "1"
      ? <p>ज़्यादातर मसौदे संपादक पढ़ते हैं। कुछ विषयों की ख़बरें, जब कई संस्थानों की रिपोर्टें आपस में मेल खाती हों, अपने-आप प्रकाशित हो सकती हैं। संवेदनशील विषयों की ख़बरें संपादक के पढ़े बिना प्रकाशित नहीं होतीं।</p>
      : <p>AI से बना हर मसौदा प्रकाशित होने से पहले संपादक पढ़ते हैं।</p>}
    <p>प्रकाशन से पहले यह भी जांचा जाता है कि भाषा किसी स्रोत से बहुत मिलती-जुलती न हो और ऐसे आंकड़े न हों जो रिपोर्टों में नहीं हैं। फिर भी ग़लती हो सकती है।</p>
    <h2>तस्वीरें</h2><p>हम दूसरे संस्थानों की तस्वीरें नहीं उठाते। हर तस्वीर के साथ उसका श्रेय दिया जाता है।</p>
    <h2>सुधार</h2><p>ग़लती मिलने पर हम ख़बर ठीक करते हैं और बदलाव <a href="/corrections">भूल सुधार</a> पन्ने पर लिखते हैं। <a href="/contact?topic=correction">ग़लती बताएं</a></p>
    <h2>विज्ञापन</h2><p>विज्ञापन ख़बरों से अलग और “विज्ञापन” लिखकर दिखाए जाते हैं। विज्ञापनदाता ख़बरें तय नहीं करते।</p></> },
  privacy: { title: "निजता नीति", body: (s) => <>
    <h2>हम क्या रखते हैं</h2>
    <p>खाता बनाने पर आपका नाम, ईमेल, देश, पेशा और पसंद के विषय। पासवर्ड सीधे नहीं, एन्क्रिप्टेड रूप में रहता है। न्यूज़लेटर के लिए आपका ईमेल। संपर्क फ़ॉर्म से भेजा गया संदेश।</p>
    <h2>पढ़ने के आंकड़े</h2><p>हम गिनते हैं कि कौन-सा पन्ना कितनी बार पढ़ा गया और पाठक किस वेबसाइट से आए। इन आंकड़ों में आपका नाम, IP पता या कोई पहचान नहीं रखी जाती।</p>
    <h2>कुकी</h2><p>लॉग इन करने पर एक ज़रूरी कुकी लगती है। बिना खाते के सहेजी ख़बरें और रंग की पसंद आपके ब्राउज़र में ही रहती हैं।</p>
    {s.ads_enabled === "1" && <p>हम Google AdSense के विज्ञापन दिखाते हैं। Google और उसके साझेदार आपकी इस और दूसरी वेबसाइटों की यात्राओं के आधार पर विज्ञापन दिखाने के लिए कुकी इस्तेमाल करते हैं। निजी पसंद वाले विज्ञापन आप <a href="https://adssettings.google.com">Google की विज्ञापन सेटिंग</a> में बंद कर सकते हैं। <a href="https://policies.google.com/technologies/partner-sites">Google डेटा का इस्तेमाल कैसे करता है</a></p>}
    <h2>दूसरी सेवाएं</h2><p>Google से लॉग इन करने पर Google हमें आपका नाम और ईमेल देता है। हम पाठकों की जानकारी AI सेवाओं को नहीं भेजते और किसी को नहीं बेचते।</p>
    <h2>आपका अधिकार</h2><p>आप <a href="/account">खाता पन्ने</a> से अपनी जानकारी बदल, डाउनलोड या मिटा सकते हैं।{s.contact_email && <> सवाल हो तो {s.contact_email} पर लिखें।</>}</p></> },
  terms: { title: "शर्तें", body: (s) => <>
    <h2>साइट का इस्तेमाल</h2><p>{s.site_name} पढ़ना मुफ़्त है। साइट को नुकसान पहुंचाने या किसी और के खाते में घुसने की कोशिश न करें।</p>
    <h2>सामग्री</h2><p>ख़बरों का लिंक शेयर कर सकते हैं। पूरा लेख कहीं और छापने से पहले अनुमति लें।</p>
    <h2>जानकारी की सीमा</h2><p>ख़बरें प्रकाशन के समय उपलब्ध जानकारी पर आधारित हैं और बाद में बदल सकती हैं। सेहत, पैसे या क़ानून से जुड़ा फ़ैसला लेने से पहले विशेषज्ञ से सलाह लें।</p>
    <h2>कॉपीराइट की शिकायत</h2><p>अगर लगता है कि आपकी सामग्री यहां बिना अनुमति इस्तेमाल हुई है, तो <a href="/contact">संपर्क पन्ने</a> पर “कॉपीराइट” चुनकर लिंक के साथ लिखें।</p>
    <h2>खाता</h2><p>अपना पासवर्ड किसी को न दें। शर्तें तोड़ने पर खाता बंद किया जा सकता है।</p></> },
};
for (const [path, info] of Object.entries(INFO)) pub.get(`/${path}`, async (c) => page(c, <Page title={info.title} path={`/${path}`} user={c.get("user")}><Heading h1>{info.title}</Heading><div className="prose">{info.body(await settings())}</div></Page>));

pub.get("/media/:id", async (c) => {
  const m = await one("select mime,bytes from media where id=?", Number(c.req.param("id")) || 0);
  if (!m) return c.notFound();
  return c.body(new Uint8Array(m.bytes), 200, { "content-type": m.mime, "cache-control": "public, max-age=31536000, immutable" });
});

pub.get("/:cat", async (c, next) => {
  const cat = (await categories()).find((x) => x.slug === c.req.param("cat"));
  return cat ? listing(c, { base: `/${cat.slug}`, title: cat.name, intro: cat.blurb, section: cat.slug, where: "a.category=?", args: [cat.slug], cat: false }) : next();
});
