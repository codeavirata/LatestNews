import { NEXT } from "../agent/brief.ts";
import { Fragment } from "react";
import { Hono, type Context } from "hono";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading as H } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { all, categories, now, one, run, settings, type Row } from "../db.ts";
import { config } from "../config.ts";
import type { Env } from "../types.ts";
import { countPublished, fullArticle, general, listPublished, pinned, search, TAG_MIN, TAGGED, trending } from "../lib/content.ts";
import { clientIp, limited, token, validEmail } from "../lib/auth.ts";
import { emailReady, mailLayout, sendMail } from "../lib/email.ts";
import { STOCK } from "../lib/stock.ts";
import { clip, dateTimeHi, dayKey, parseList, plain, readMinutes, words } from "../lib/text.ts";
import { Area, Field, Pick, Submit, Trap } from "../views/form.tsx";
import { Icon } from "../views/icons.tsx";
import { Ad, Caption, Card, Clock, Cover, Heading, NewsletterForm, Page, Pager, Ranked, Raw, SaveButton, ShareButton, Time, Unit } from "../views/layout.tsx";
import { page } from "../views/render.ts";
import { About, ABOUT_TITLE } from "./about.tsx";
import { Policy, POLICY_TITLE } from "./policy.tsx";
import { breadcrumbs, itemList, newsArticle, organization, person, website } from "../views/schema.ts";

export const pub = new Hono<Env>();
const PER = 20;
const pageNo = (c: any) => Math.min(500, Math.max(1, parseInt(c.req.query("page") ?? "1") || 1));
const paged = (base: string, page: number) => (page > 1 ? `${base}?page=${page}` : base);

pub.get("/", async (c) => {
  const user = c.get("user");
  const cats = await categories();
  const order = await pinned();
  const top = (await listPublished("a.featured>0", [], 20)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const recent = await listPublished("1=1", [], 16);
  const [lead, ...rest] = [...top, ...recent.filter((a) => !order.includes(a.id))];
  // With only a few stories they all stand beside the main one. The column of latest headlines opens once there are enough for both.
  const beside = rest.length < 7 ? rest : rest.slice(0, rest.length < 10 ? 4 : 6);
  const latest = rest.slice(beside.length, beside.length + 9).sort((a, b) => b.published_at - a.published_at);
  const used = new Set([lead, ...beside].map((a) => a?.id));
  const found: { cat: Row; items: Row[] }[] = [];
  for (const cat of cats) {
    const items = (await listPublished("a.category=?", [cat.slug], 11)).filter((a) => !used.has(a.id)).slice(0, 4);
    if (items.length) found.push({ cat, items });
  }
  const hot = recent.length > 5 ? await trending(5) : [];
  const facts = lead ? parseList((await one("select key_points from articles where id=?", lead.id))?.key_points).slice(0, 3) : [];
  const bare = cats.filter((x) => !found.some((b) => b.cat.slug === x.slug) && ![lead, ...beside].some((a) => a?.category === x.slug));
  const s = await settings(), name = s.site_name;
  const panels = (list: typeof found) => list.length > 0 && <div className="panels">{list.map(({ cat, items }) => (
    <Unit key={cat.slug} title={cat.name} href={`/${cat.slug}`}>
      <Card a={items[0]} size="top" cat={false} />
      {items.length > 1 && <div className="thumbs">{items.slice(1).map((a) => <Card key={a.id} a={a} size="thumb" />)}</div>}
    </Unit>
  ))}</div>;
  return page(c, <Page title={name} path="/" user={user} rail={false} ads={!!lead} jsonLd={[await website(), await organization(), itemList(recent)]}>
      <h1 className="hide">{name}: {s.tagline}</h1>
      {recent.some((a) => a.is_sample) && <p className="sample">साइट अभी तैयार हो रही है। यहां नमूना लेख दिख रहे हैं।</p>}
      {lead ? <>
        <div className="front">
          <section className={beside.length ? "box opener" : "box opener alone"} aria-label="बड़ी ख़बरें">
            <Lead a={lead} facts={facts} />
            {beside.length > 0 && <div className="thumbs">{beside.map((a) => <Card key={a.id} a={a} size="thumb" />)}</div>}
          </section>
          {latest.length > 2 ? <Unit title="ताज़ा ख़बरें" href="/latest"><Timed items={latest} /></Unit>
            : <Unit title="विषय चुनें"><ul className="index">{cats.map((x) => <li key={x.slug}><a href={`/${x.slug}`}><b>{x.name}</b><span>{x.blurb}</span></a></li>)}</ul></Unit>}
        </div>
        <Ad slot="home" user={user} />
        {panels(found.slice(0, 3))}
        {hot.length > 4 && <Unit className="hot" title="सबसे ज़्यादा पढ़ी गईं" href="/trending"><Ranked items={hot} /></Unit>}
        {panels(found.slice(3))}
        {latest.length > 2 && bare.length > 2 && <Unit title="बाक़ी विषय"><Topics cats={bare} /></Unit>}
      </> : <Opening cats={cats} s={s} />}
    </Page>,
  );
});

/** The main story, with its key facts on the front page itself. */
const Lead = ({ a, facts }: { a: Row; facts: string[] }) => (
  <article className={a.cover_id ? "lead" : "lead plain"}>
    <H level={2} textWrap="pretty"><a href={`/news/${a.slug}`}>{a.title}</a></H>
    {a.cover_id && <a className="pic" href={`/news/${a.slug}`} tabIndex={-1} aria-hidden="true"><Cover a={a} eager /></a>}
    <div className="words">
      {a.dek && <p className="dek">{a.dek}</p>}
      {facts.length > 0 && <ul className="facts">{facts.map((x) => <li key={x}>{x}</li>)}</ul>}
      <div className="meta"><a href={`/${a.category}`}>{a.cat_name}</a><Time t={a.published_at} /><SaveButton id={a.id} /></div>
    </div>
  </article>
);
/** Headlines beside the time each was published. */
const Timed = ({ items }: { items: Row[] }) => <ol className="timed">{items.map((a) => <li key={a.id}><Clock t={a.published_at} /><H level={3} textWrap="pretty"><a href={`/news/${a.slug}`}>{a.title}</a></H></li>)}</ol>;

/** The home page before the first story: what the site will cover, instead of a blank page. */
const Opening = ({ cats, s }: { cats: Row[]; s: Record<string, string> }) => <>
  <section className="box opening">
    <div><H level={2}>{s.tagline}</H><p>{s.site_name} पर ख़बरें जल्द शुरू हो रही हैं। हर ख़बर में ज़रूरी तथ्य पहले, आसान हिंदी में।</p></div>
    {emailReady() && <div className="opening-mail"><H level={3}>पहली ख़बर ईमेल पर पाएं</H><NewsletterForm /></div>}
  </section>
  <Unit title="सभी विषय"><Topics cats={cats} /></Unit>
</>;
const Topics = async ({ cats }: { cats: Row[] }) => {
  return <ul className="topics">{cats.map((c) => <li key={c.slug}><a href={`/${c.slug}`}>{STOCK[c.slug]?.[0] && <span className="cover"><img src={`/stock/${STOCK[c.slug][0].file}`} alt="" width="1024" height="576" loading="lazy" /></span>}<b>{c.name}</b><span>{c.blurb}</span></a></li>)}</ul>;
};
/** For a list with nothing in it yet: says so, then offers the newest stories or the other sections. */
const Nothing = async ({ title, text, except }: { title: string; text?: string; except?: string }) => {
  const other = await listPublished("1=1", [], 6), cats = (await categories()).filter((x) => x.slug !== except);
  return <><div className="nothing"><H level={2}>{title}</H>{text && <p>{text}</p>}</div>
    {other.length ? <><Heading href="/latest">अभी पढ़ें</Heading><div className="list">{other.map((a) => <Card key={a.id} a={a} />)}</div></> : <><Heading>{except ? "बाक़ी विषय" : "सभी विषय"}</Heading><Topics cats={cats} /></>}</>;
};

const List = ({ items, cat, user, first }: { items: Row[]; cat?: boolean; user: Row | null; first?: boolean }) => (
  <div className="list">{items.map((a, i) => <Fragment key={a.id}><Card a={a} cat={cat} size={first && i === 0 ? "lead" : "row"} />{i === 5 && items.length > 8 && <Ad slot="feed" user={user} />}</Fragment>)}</div>
);

async function listing(c: any, o: { base: string; title: string; intro?: string; searchTitle?: string; description?: string; hide?: boolean; where?: string; args?: any[]; section?: string; jsonLd?: object[]; extra?: any; cat?: boolean }) {
  const at = pageNo(c);
  const items = await listPublished(o.where, o.args, PER + 1, (at - 1) * PER);
  if (at > 1 && !items.length) return c.notFound();
  const more = items.length > PER;
  const shown = items.slice(0, PER);
  const nth = (t: string) => (at > 1 ? `${t}, पन्ना ${at}` : t);
  return page(c, <Page title={nth(o.title)} searchTitle={o.searchTitle && nth(o.searchTitle)} description={o.description || o.intro} path={paged(o.base, at)} user={c.get("user")} section={o.section} ads={shown.length > 3} noindex={!shown.length || o.hide}
      prev={at > 1 ? paged(o.base, at - 1) : undefined} next={more ? paged(o.base, at + 1) : undefined}
      jsonLd={[breadcrumbs([[o.title, o.base]]), itemList(shown), ...(o.jsonLd ?? [])]}>
      <Unit title={o.title} h1>
      {(o.intro || o.extra) && <div className="intro">{o.intro && <p>{o.intro}</p>}{o.extra}</div>}
      {shown.length ? <List items={shown} cat={o.cat} user={c.get("user")} first={at === 1 && shown.length > 3} /> : <Nothing title={o.section ? `${o.title} की पहली ख़बर जल्द यहां होगी` : "यहां अभी कोई ख़बर नहीं है"} except={o.section} />}
      <Pager base={o.base} page={at} more={more} />
      </Unit>
    </Page>,
  );
}

pub.get("/latest", (c) => listing(c, { base: "/latest", title: "ताज़ा ख़बरें", searchTitle: "आज की ताज़ा ख़बरें, हिंदी समाचार", description: "देश, दुनिया, राजनीति, कारोबार, खेल और मनोरंजन की आज की ताज़ा ख़बरें और हिंदी समाचार, सबसे नई ख़बर सबसे ऊपर।", intro: "सबसे नई ख़बरें, समय के क्रम में।" }));
pub.get("/trending", async (c) => {
  const items = await trending(20);
  return page(c, <Page title="ट्रेंडिंग ख़बरें" description="पिछले तीन दिनों में सबसे ज़्यादा पढ़ी गई ख़बरें।" path="/trending" user={c.get("user")} rail={false} ads={items.length > 3} jsonLd={[breadcrumbs([["ट्रेंडिंग", "/trending"]]), itemList(items)]}>
      <Unit title="ट्रेंडिंग" h1>
      <div className="intro"><p>पिछले तीन दिनों में सबसे ज़्यादा पढ़ी गई ख़बरें।</p></div>
      {items.length ? <ol className="list ranked big">{items.map((a) => <li key={a.id}><Card a={a} /></li>)}</ol> : <Nothing title="अभी कोई ख़बर ट्रेंड नहीं कर रही" />}
      </Unit>
    </Page>,
  );
});
pub.get("/tag/:tag", async (c) => {
  const t = c.req.param("tag").slice(0, 80);
  return listing(c, { base: `/tag/${encodeURIComponent(t)}`, title: t, searchTitle: `${t}: ताज़ा ख़बरें और समाचार`, description: `${t} से जुड़ी ताज़ा ख़बरें और समाचार हिंदी में।`,
    hide: (await countPublished(TAGGED, [t])) < TAG_MIN, where: TAGGED, args: [t] });
});
pub.get("/series", async (c) => {
  const list = await all("select s.*,(select count(*) from articles a where a.series_id=s.id and a.status='published') n from series s order by s.id desc");
  return page(c, <Page title="सीरीज़" description="एक विषय पर कई हिस्सों में पूरी जानकारी।" path="/series" user={c.get("user")} noindex={!list.some((s) => s.n)}>
      <Unit title="सीरीज़" h1>
      <div className="intro"><p>एक विषय पर कई हिस्सों में पूरी जानकारी।</p></div>
      <div className="list">{list.filter((s) => s.n).map((s) => <section key={s.id} className="series"><H level={2}><a href={`/series/${s.slug}`}>{s.title}</a></H><Text as="p" color="secondary">{s.description}</Text><Badge label={`${s.n} ख़बरें`} /></section>)}</div>
      {!list.some((s) => s.n) && <Nothing title="अभी कोई सीरीज़ नहीं है" />}
      </Unit>
    </Page>,
  );
});
pub.get("/series/:slug", async (c) => {
  const s = await one("select * from series where slug=?", c.req.param("slug"));
  return s ? listing(c, { base: `/series/${s.slug}`, title: s.title, intro: s.description, where: "a.series_id=?", args: [s.id] }) : c.notFound();
});
pub.get("/author/:slug", async (c) => {
  const slug = c.req.param("slug"), s = await settings();
  if (slug === "desk") return listing(c, { base: "/author/desk", title: s.desk_name, intro: `${s.site_name} की डेस्क।`, where: "a.author_id is null", extra: <Button label="नीति और शर्तें पढ़ें" href="/terms" /> });
  const u = await one("select id,name,slug,bio from users where slug=? and role<>'reader'", slug);
  return u && (await countPublished("a.author_id=?", [u.id])) ? listing(c, { base: `/author/${u.slug}`, title: u.name, intro: u.bio, where: "a.author_id=?", args: [u.id], jsonLd: [person(u)] }) : c.notFound();
});

pub.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 100), at = pageNo(c);
  const items = q ? await search(q, PER + 1, (at - 1) * PER) : [];
  return page(c, <Page title={q ? `खोज: ${q}` : "खोजें"} path="/search" user={c.get("user")} noindex>
      <div className="sheet"><Heading h1>खोजें</Heading><form className="searchbar" action="/search" role="search"><input type="search" name="q" defaultValue={q} aria-label="क्या खोजना है" placeholder="जैसे: मानसून, यूपीआई, संसद" autoFocus={!q} /><Submit label="खोजें" /></form></div>
      {q && (items.length ? <div className="box"><List items={items.slice(0, PER)} user={c.get("user")} /></div> : <EmptyState headingLevel={2} title={`“${q}” के लिए कुछ नहीं मिला`} description="कम शब्द लिखें या दूसरी वर्तनी आज़माएं।" />)}
      <Pager base={`/search?q=${encodeURIComponent(q)}`} page={at} more={items.length > PER} />
    </Page>,
  );
});

pub.get("/news/:slug", async (c) => {
  const a = await fullArticle("a.slug=? and a.status='published'", c.req.param("slug"));
  return a ? articlePage(c, a) : c.notFound();
});

const PART_NAME = /<h([23])>(?:\s|&nbsp;|<\/?strong>)*(?:लीड|पूरी कहानी)(?:\s|:|&nbsp;|<\/?strong>)*<\/h\1>/g;
const OWN_NUMBERS = new RegExp("<h[23]>(?:\\s|<strong>)*मुख्य आ[ँं]कड़े".normalize("NFC"));
/** Also used for previews in the workspace, so editors see exactly what readers get. */
export async function articlePage(c: Context<Env>, a: Row, preview = false) {
  const user = c.get("user"), s = await settings();
  // Text pasted from elsewhere can carry its own key numbers section, and the bare names of its parts as headings. Neither is shown to readers.
  a.body = a.body.replace(PART_NAME, "");
  const points = OWN_NUMBERS.test(a.body.normalize("NFC")) ? [] : parseList(a.key_points), tags = parseList(a.tags);
  const corrections = await all("select note,created_at from corrections where article_id=? order by id", a.id);
  const saved = user && (await one("select 1 from bookmarks where user_id=? and article_id=?", user.id, a.id));
  const reviewer = a.reviewer_id && a.reviewer_id !== a.author_id ? await one("select name from users where id=?", a.reviewer_id) : null;
  const inSeries = a.series_id ? await listPublished("a.series_id=? and a.id<>?", [a.series_id, a.id], 4) : [];
  const related = await listPublished("a.id<>? and (a.category=? or exists(select 1 from json_each(a.tags) x join json_each(?) y on x.value=y.value))", [a.id, a.category, a.tags], 4);
  if (related.length < 4) for (const r of await listPublished("a.id<>?", [a.id], 6)) if (related.length < 4 && !related.some((x) => x.id === r.id)) related.push(r);
  const shown = [a.id, ...related.map((x) => x.id)];
  const latest = await listPublished(`a.id not in (${shown.map(() => "?").join(",")})`, shown, 6);
  const outlets = s.show_sources === "1" && a.cluster_id ? await all("select outlet, min(url) url from items where cluster_id=? group by outlet", a.cluster_id) : [];
  const url = `${config.siteUrl}/news/${a.slug}`;
  const updated = a.updated_at - a.published_at > 5 * 60e3;
  // The ad sits after the fourth paragraph of longer articles only, never inside a list or quote.
  const open = (at: number) => { const t = a.body.slice(0, at), n = (r: RegExp) => (t.match(r) ?? []).length; return n(/<(ul|ol|blockquote|table)\b/g) > n(/<\/(ul|ol|blockquote|table)>/g); };
  const ps = [...a.body.matchAll(/<\/p>(?=<(p|h2))/g)].filter((m) => !open(m.index!));
  const cut = words(plain(a.body)).length > 220 && ps.length > 5 ? ps[3].index! + 4 : a.body.length;
  const ads = !a.no_ads && !preview;
  // A story with a "what happens next" ending shows its key numbers just before it. Others show theirs at the top.
  const next = points.length ? a.body.lastIndexOf(`<h2>${NEXT}</h2>`) : -1, end = next > 0 ? next : a.body.length, half = Math.min(cut, end);
  const box = points.length > 0 && <section className="points"><H level={2}>{next > 0 ? "मुख्य आँकड़े और तारीख़ें" : "मुख्य बातें"}</H><ul className="facts">{points.map((p) => <li key={p}>{p}</li>)}</ul></section>;
  return page(c, <Page title={a.title} searchTitle={a.seo_title} description={a.seo_description || a.dek || clip(plain(a.body), 155)} path={`/news/${a.slug}`} user={user} type="article" article={a} section={a.category} ads={ads} noindex={preview || !!a.is_sample}
      image={a.cover_id && !general(a) ? `/media/${a.cover_id}` : undefined} jsonLd={[await newsArticle(a), breadcrumbs([[a.cat_name, `/${a.category}`], [a.title, `/news/${a.slug}`]])]}
      rail={latest.length > 0 && <Unit title="ताज़ा ख़बरें" href="/latest">{latest.map((x) => <Card key={x.id} a={x} size="text" />)}</Unit>}>
      <article className="box story">
        <header>
          <a className="section" href={`/${a.category}`}>{a.cat_name}</a>
          <H level={1} type="display-2" textWrap="pretty">{a.title}</H>
          {a.dek && <p className="dek">{a.dek}</p>}
        </header>
        <div className="about">
          <div className="byline">
            <a href={`/author/${a.author_slug ?? "desk"}`} rel="author">{a.author_name ?? s.desk_name}</a>
            <time dateTime={new Date(a.published_at).toISOString()}>{dateTimeHi(a.published_at)}</time>
            {updated && <span>अपडेट: <time dateTime={new Date(a.updated_at).toISOString()}>{dateTimeHi(a.updated_at)}</time></span>}
            <span>{readMinutes(a.body)} मिनट में पढ़ें</span>
          </div>
          <div className="actions">
            <SaveButton id={a.id} on={!!saved} />
            <a className="act" href={`https://wa.me/?text=${encodeURIComponent(`${a.title}\n${url}`)}`} rel="noopener" target="_blank"><Icon name="send" /><span>WhatsApp</span></a>
            <ShareButton a={a} />
            <button type="button" className="act" data-copy={url}><Icon name="link" /><span>लिंक कॉपी करें</span></button>
          </div>
        </div>
        <div className="read">
        {a.cover_id ? <figure><Cover a={a} eager /><Caption a={a} /></figure> : null}
          {a.is_sample ? <Banner status="info" title="यह साइट दिखाने के लिए रखा गया नमूना लेख है।" /> : null}
          {s.show_ai_label === "1" && a.origin === "ai" && <Banner status="info" title="यह ख़बर AI की मदद से तैयार की गई है।" />}
          {next <= 0 && box}
          <Raw className="body" html={a.body.slice(0, half)} />
          {ads && half < end && <Ad slot="article" user={user} />}
          {half < end && <Raw className="body" html={a.body.slice(half, end)} />}
          {next > 0 && <>{box}<Raw className="body" html={a.body.slice(end)} /></>}
          {corrections.length > 0 && <section className="note" id="corrections"><H level={2}>भूल सुधार</H>{corrections.map((x, i) => <p key={i}>{dateTimeHi(x.created_at)}: {x.note}</p>)}</section>}
          {outlets.length > 0 && <p className="small">इन संस्थानों की रिपोर्टों के तथ्यों पर आधारित: {outlets.map((o, i) => <Fragment key={o.outlet}>{i > 0 && ", "}<a href={o.url} rel="noopener nofollow">{o.outlet}</a></Fragment>)}</p>}
          {tags.length > 0 && <div className="tags">{tags.map((t) => <Token key={t} size="lg" label={t} href={`/tag/${encodeURIComponent(t)}`} />)}</div>}
          <p className="small after">{reviewer && <span>संपादन: {reviewer.name}</span>}<a href="/terms">नीति और शर्तें</a><a href={`/contact?topic=correction&about=${encodeURIComponent(a.slug)}`}>ग़लती दिखी? हमें बताएं</a></p>
          {inSeries.length > 0 && <section className="in-series"><H level={2}><a href={`/series/${a.series_slug}`}>सीरीज़: {a.series_title}</a></H>{inSeries.map((x) => <Card key={x.id} a={x} size="text" />)}</section>}
        </div>
      </article>
      {ads && <Ad slot="end" user={user} />}
      {related.length > 0 && <Unit title="यह भी पढ़ें"><div className="pair">{related.map((x) => <Card key={x.id} a={x} size="thumb" />)}</div></Unit>}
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
  return page(c, <div className="list">{items.map((a) => <Card key={a.id} a={a} />)}</div>);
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
      <Unit title="सहेजी ख़बरें" h1>
      {!u && <div className="intro"><p>ये ख़बरें इसी ब्राउज़र में सहेजी हैं। हर डिवाइस पर पाने के लिए <a href="/login?next=/bookmarks"><u>लॉग इन करें</u></a>।</p></div>}
      <div id="local-saved">{items.length ? <List items={items} user={u} /> : <EmptyState headingLevel={2} title="अभी कुछ सहेजा नहीं है" description="किसी ख़बर के नीचे “सहेजें” दबाएं।" actions={<Button label="ताज़ा ख़बरें देखें" href="/latest" />} />}</div>
      </Unit>
    </Page>,
  );
});

const Note = async ({ title, user, path, children }: any) => <Page title={title} path={path} user={user} noindex><div className="sheet"><Heading h1>{title}</Heading><div className="prose">{children}</div></div></Page>;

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
      <div className="sheet">
      <Heading h1>संपर्क</Heading>
      {sent && <Banner status="success" title="आपका संदेश मिल गया। संपादकीय टीम इसे पढ़ेगी।" />}
      <form className="form" method="post" action="/contact">
        <Field label="नाम" name="name" required maxLength={100} autoComplete="name" />
        <Field label="ईमेल" name="email" type="email" required autoComplete="email" />
        <Pick label="विषय" name="topic" value={["correction", "copyright", "grievance"].includes(topic ?? "") ? topic! : "general"} options={[["general", "सामान्य"], ["correction", "ख़बर में ग़लती"], ["copyright", "कॉपीराइट"], ["grievance", "शिकायत"]]} />
        <Area label="संदेश" name="body" rows={6} required value={about ? `ख़बर: ${config.siteUrl}/news/${about}\n\n` : ""} />
        <Trap />
        <Submit label="संदेश भेजें" />
      </form>
      <div className="prose">
        {s.contact_email && <p>ईमेल: <a href={`mailto:${s.contact_email}`}>{s.contact_email}</a></p>}
        {s.publisher_name && <p>प्रकाशक: {s.publisher_name}{s.publisher_address && `, ${s.publisher_address}`}</p>}
        {s.grievance_name && <p>शिकायत अधिकारी: {s.grievance_name}{s.grievance_email && <>, <a href={`mailto:${s.grievance_email}`}>{s.grievance_email}</a></>}</p>}
      </div>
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
      <div className="sheet">
      <Heading h1>भूल सुधार</Heading>
      <div className="prose"><p>तथ्य की ग़लती मिलने पर हम ख़बर ठीक करते हैं और बदलाव यहां और ख़बर के नीचे लिखते हैं। <a href="/contact?topic=correction">ग़लती बताएं</a></p>
        {list.length ? list.map((x, i) => <Fragment key={i}><h2><a href={`/news/${x.slug}`}>{x.title}</a></h2><p>{x.note}<br /><span className="small"><Time t={x.created_at} /></span></p></Fragment>) : <p>अब तक कोई सुधार दर्ज नहीं है।</p>}</div>
      </div>
    </Page>,
  );
});

const INFO: Record<string, { title: string; body: (s: Record<string, string>) => any }> = {
  about: { title: ABOUT_TITLE, body: (s) => <About s={s} /> },
  privacy: { title: "निजता नीति", body: (s) => <>
    <h2>हम क्या रखते हैं</h2>
    <p>खाता बनाने पर आपका नाम, ईमेल, देश, पेशा और पसंद के विषय। पासवर्ड सीधे नहीं, एन्क्रिप्टेड रूप में रहता है। न्यूज़लेटर के लिए आपका ईमेल। संपर्क फ़ॉर्म से भेजा गया संदेश।</p>
    <h2>पढ़ने के आंकड़े</h2><p>हम गिनते हैं कि कौन-सा पन्ना कितनी बार पढ़ा गया और पाठक किस वेबसाइट से आए। इन आंकड़ों में आपका नाम, IP पता या कोई पहचान नहीं रखी जाती।</p><p>साइट की सुरक्षा और ख़राबी ढूंढने के लिए तकनीकी लॉग कुछ समय तक रखे जाते हैं। इनमें IP पता और खोला गया पन्ना हो सकता है।</p>
    <h2>कुकी</h2><p>लॉग इन करने पर एक ज़रूरी कुकी लगती है। बिना खाते के सहेजी ख़बरें और रंग की पसंद आपके ब्राउज़र में ही रहती हैं।</p>
    {s.ads_enabled === "1" && <p>हम Google AdSense के विज्ञापन दिखाते हैं। Google और उसके साझेदार आपकी इस और दूसरी वेबसाइटों की यात्राओं के आधार पर विज्ञापन दिखाने के लिए कुकी इस्तेमाल करते हैं। निजी पसंद वाले विज्ञापन आप <a href="https://adssettings.google.com">Google की विज्ञापन सेटिंग</a> में बंद कर सकते हैं। <a href="https://policies.google.com/technologies/partner-sites">Google डेटा का इस्तेमाल कैसे करता है</a></p>}
    <h2>दूसरी सेवाएं</h2><p>कुछ ख़बरों में YouTube का वीडियो होता है। ऐसा पन्ना खोलने पर आपका ब्राउज़र YouTube से जुड़ता है।</p><p>Google से लॉग इन करने पर Google हमें आपका नाम और ईमेल देता है। हम पाठकों की जानकारी किसी को नहीं बेचते।</p>
    <h2>आपका अधिकार</h2><p>आप <a href="/account">खाता पन्ने</a> से अपनी जानकारी बदल, डाउनलोड या मिटा सकते हैं।{s.contact_email && <> सवाल हो तो {s.contact_email} पर लिखें।</>}</p></> },
  terms: { title: POLICY_TITLE, body: () => <Policy /> },
};
for (const [path, info] of Object.entries(INFO)) pub.get(`/${path}`, async (c) => page(c, <Page title={info.title} path={`/${path}`} user={c.get("user")}><div className="sheet"><Heading h1>{info.title}</Heading><div className="prose">{info.body(await settings())}</div></div></Page>));
// The separate editorial policy page is gone. Old links and search results lead to the one policy.
pub.get("/editorial-policy", (c) => c.redirect("/terms", 302));

pub.get("/photos", async (c) => {
  const cats = await categories();
  return page(c, <Page title="तस्वीरों का श्रेय" description="साइट की तस्वीरें किसने खींचीं और किस लाइसेंस पर छपी हैं।" path="/photos" user={c.get("user")} noindex>
      <div className="sheet"><Heading h1>तस्वीरों का श्रेय</Heading><div className="prose"><p>ख़बरों की तस्वीरों का श्रेय हर ख़बर में तस्वीर के नीचे दिया है। नीचे की तस्वीरें विषयों की सूची में लगती हैं और इन फ़ोटोग्राफ़रों की हैं। छापते समय किनारे काटे गए हैं।</p>
        <ul className="credits">{cats.flatMap((k) => (STOCK[k.slug] ?? []).map((x) => <li key={x.file}><img src={`/stock/${x.file}`} alt={x.alt} width="1024" height="576" loading="lazy" /><span>{x.alt}<br /><a href={x.source} rel="noopener">{x.author}</a>, <a href={x.license_url} rel="license noopener">{x.license}</a></span></li>))}</ul></div></div>
    </Page>,
  );
});
pub.get("/media/:id", async (c) => {
  const m = await one("select mime,bytes from media where id=?", Number(c.req.param("id")) || 0);
  if (!m) return c.notFound();
  return c.body(new Uint8Array(m.bytes), 200, { "content-type": m.mime, "cache-control": "public, max-age=31536000, immutable" });
});

pub.get("/:cat", async (c, next) => {
  const cat = (await categories()).find((x) => x.slug === c.req.param("cat"));
  return cat ? listing(c, { base: `/${cat.slug}`, title: cat.name, searchTitle: `${cat.name} की ताज़ा ख़बरें, हिंदी समाचार`, description: `${cat.name} की ताज़ा ख़बरें और समाचार हिंदी में। ${cat.blurb}।`, intro: cat.blurb, section: cat.slug, where: "a.category=?", args: [cat.slug], cat: false }) : next();
});
