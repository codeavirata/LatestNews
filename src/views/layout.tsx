import { Logo } from "./logo.tsx";
import { assetVersion } from "#platform";
import type { ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Heading as H } from "@astryxdesign/core/Heading";
import { Theme } from "@astryxdesign/core/theme";
import { config } from "../config.ts";
import { all, categories, settings, type Row } from "../db.ts";
import { breaking, general, REPRESENTS, talking, trending } from "../lib/content.ts";
import { atLeast } from "../lib/auth.ts";
import { emailReady } from "../lib/email.ts";
import { agoHi, clockHi, todayHi } from "../lib/text.ts";
import { khabarTheme } from "../theme/khabar.js";
import { Trap } from "./form.tsx";
import { Icon, type IconName } from "./icons.tsx";

export const asset = (path: string) => `${path}?v=${assetVersion(path)}`;
export const Raw = ({ html, className }: { html: string; className?: string }) => <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
const Json = ({ data }: { data: object }) => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;

export interface PageProps {
  title: string;
  /** The title search engines show, when it should say more than the one on the page. */
  searchTitle?: string;
  description?: string; path: string; user: Row | null; children?: ReactNode;
  type?: "website" | "article"; image?: string; jsonLd?: object[]; noindex?: boolean; ads?: boolean; section?: string; article?: Row; prev?: string; next?: string;
  /** What stands above the usual side column, or `false` for a page without one. */
  rail?: ReactNode | false;
}
const adsReady = (s: Record<string, string>) => s.ads_enabled === "1" && /^ca-pub-\d{16}$/.test(s.ads_publisher);


export const Page = async (p: PageProps) => {
  const s = await settings();
  const cats = await categories();
  const url = config.siteUrl + p.path;
  const hidden = p.noindex || s.noindex === "1";
  const title = p.path === "/" ? `${s.site_name}: ${s.tagline}` : `${p.searchTitle || p.title} | ${s.site_name}`;
  const desc = p.description || s.site_description;
  const image = p.image ? config.siteUrl + p.image : `${config.siteUrl}/og.png`;
  const adsOn = p.ads && adsReady(s) && !atLeast(p.user, "writer");
  const flash = await breaking(), talk = await talking();
  const here = (path: string) => (p.path === path ? "page" as const : undefined);
  const tabs: [string, string, IconName][] = [["/", "होम", "home"], ["/latest", "ताज़ा", "clock"], ["/trending", "ट्रेंडिंग", "trend"], ["/bookmarks", "सहेजी", "save"], [p.user ? "/account" : "/login", p.user ? "खाता" : "लॉग इन", "user"]];
  const hot = p.rail === false ? [] : (await trending(6)).filter((a) => a.id !== p.article?.id).slice(0, 5);
  // Lets the save buttons on every card start in the right state.
  const saved = p.user ? (await all("select article_id id from bookmarks where user_id=? order by created_at desc limit 200", p.user.id)).map((r) => r.id).join(",") : undefined;
  return (
    <html lang="hi" data-astryx-theme="khabar">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{title}</title>
        <meta name="description" content={desc} />
        <meta name="robots" content={hidden ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"} />
        {!p.noindex && <link rel="canonical" href={url} />}
        {p.prev && <link rel="prev" href={config.siteUrl + p.prev} />}
        {p.next && <link rel="next" href={config.siteUrl + p.next} />}
        <meta property="og:site_name" content={s.site_name} />
        <meta property="og:locale" content="hi_IN" />
        <meta property="og:type" content={p.type ?? "website"} />
        <meta property="og:title" content={p.path === "/" ? title : p.title} />
        <meta property="og:description" content={desc} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={image} />
        {p.image && p.article?.cover_alt && <meta property="og:image:alt" content={p.article.cover_alt} />}
        <meta name="twitter:card" content="summary_large_image" />
        {p.article && <meta property="article:published_time" content={new Date(p.article.published_at).toISOString()} />}
        {p.article && <meta property="article:modified_time" content={new Date(p.article.updated_at).toISOString()} />}
        {p.article && <meta property="article:section" content={p.article.cat_name} />}
        <meta name="theme-color" content="#0c2a5c" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="alternate" type="application/rss+xml" title={s.site_name} href="/rss.xml" />
        <link rel="preload" href="/fonts/hind-devanagari-400.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/hind-devanagari-600.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/hind-devanagari-700.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="stylesheet" href={asset("/css/site.css")} />
        <script src={asset("/js/theme.js")}></script>
        <script src={asset("/js/site.js")} defer></script>
        {adsOn && <script async src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${s.ads_publisher}`} crossOrigin="anonymous"></script>}
        {p.jsonLd?.map((d, i) => <Json key={i} data={d} />)}
      </head>
      <body data-signed-in={p.user ? "1" : "0"} data-article={p.article?.id} data-saved={saved}>
        <Theme theme={khabarTheme}>
          <a className="skip" href="#main">सीधे ख़बरों पर जाएं</a>
          {p.type === "article" && <div className="progress" aria-hidden="true"></div>}
          <header className="masthead">
            <div className="bar wrap">
              <Logo name={s.site_name} />
              <p className="today">{todayHi()}</p>
              <form className="find" action="/search" role="search"><input type="search" name="q" aria-label="ख़बर खोजें" placeholder="ख़बर खोजें" /><button aria-label="खोजें"><Icon name="search" /></button></form>
              <a className="tool only-small" href="/search" aria-label="खोजें"><Icon name="search" /></a>
              <button type="button" className="tool" id="theme" aria-label="हल्का या गहरा रंग चुनें"><Icon name="contrast" /></button>
              <a className="tool only-wide" href="/bookmarks" aria-label="सहेजी ख़बरें"><Icon name="save" /></a>
              {atLeast(p.user, "writer") && <span className="only-wide"><Button label="Workspace" href="/workspace" variant="secondary" /></span>}
              <span className="only-wide">{p.user ? <Avatar name={p.user.name} href="/account" alt="मेरा खाता" tooltip={false} size={40} /> : <Button label="लॉग इन" href="/login" variant="primary" />}</span>
            </div>
            <nav className="sections" aria-label="विषय"><div className="wrap">
              <a href="/" aria-current={here("/")}>होम</a>
              <a href="/latest" aria-current={here("/latest")}>ताज़ा</a>
              {cats.map((c) => <a key={c.slug} href={`/${c.slug}`} aria-current={p.section === c.slug ? "page" : undefined}>{c.name}</a>)}
              <a href="/trending" aria-current={here("/trending")}>ट्रेंडिंग</a>
            </div></nav>
          </header>
          {flash && <section className="flash" aria-label="ब्रेकिंग न्यूज़"><div className="wrap"><b>ब्रेकिंग</b>{flash.href ? <a href={flash.href}>{flash.text}</a> : <p>{flash.text}</p>}</div></section>}
          {talk.length > 3 && <nav className="talk" aria-label="चर्चा में"><div className="wrap"><b>चर्चा में</b>{talk.map((t) => <a key={t} href={`/tag/${encodeURIComponent(t)}`}>{t}</a>)}</div></nav>}
          <div className={p.rail === false ? "wrap" : "wrap with-rail"}>
            <main id="main">{p.children}</main>
            {p.rail !== false && (
              <aside className="rail" aria-label="और ख़बरें">
                {p.rail}
                {hot.length > 2 && <Unit title="सबसे ज़्यादा पढ़ी गईं" href="/trending"><Ranked items={hot} /></Unit>}
              </aside>
            )}
          </div>
          <Foot s={s} cats={cats} staff={atLeast(p.user, "writer")} />
          <nav className="tabbar" aria-label="मुख्य मेन्यू">{tabs.map(([href, label, icon]) => <a key={href} href={href} aria-current={here(href)}><Icon name={icon} /><span>{label}</span></a>)}</nav>
        </Theme>
      </body>
    </html>
  );
};

export const NewsletterForm = () => (
  <form className="nl" method="post" action="/newsletter">
    <div className="nl-row"><input name="email" type="email" required autoComplete="email" aria-label="आपका ईमेल" placeholder="आपका ईमेल" /><Button type="submit" variant="primary" label="जुड़ें" /></div>
    <Trap />
    <p>जब चाहें, बंद करें। <a href="/privacy">निजता नीति</a></p>
  </form>
);

const Foot = ({ s, cats, staff }: { s: Record<string, string>; cats: Row[]; staff: boolean }) => (
  <footer className="foot">
    <div className={emailReady() ? "wrap" : "wrap no-mail"}>
      <div className="foot-brand"><Logo name={s.site_name} /><p>{s.site_description}</p></div>
      <nav aria-label="सभी विषय"><h2>विषय</h2><ul>{cats.map((c) => <li key={c.slug}><a href={`/${c.slug}`}>{c.name}</a></li>)}<li><a href="/series">सीरीज़</a></li></ul></nav>
      <nav aria-label="साइट की जानकारी"><h2>जानकारी</h2><ul><li><a href="/about">हमारे बारे में</a></li><li><a href="/contact">संपर्क</a></li><li><a href="/corrections">भूल सुधार</a></li><li><a href="/photos">तस्वीरों का श्रेय</a></li>{staff && <li><a href="/workspace">Workspace</a></li>}</ul></nav>
      {emailReady() && <section><h2>न्यूज़लेटर</h2><p>सुबह की बड़ी ख़बरें एक ईमेल में।</p><NewsletterForm /></section>}
    </div>
    <div className="wrap legal"><p>© {new Date().getFullYear()} {s.publisher_name || s.site_name}</p><nav aria-label="नियम"><a href="/privacy">निजता नीति</a><a href="/terms">नीति और शर्तें</a><a href="/rss.xml">RSS</a></nav></div>
  </footer>
);

/** A titled panel of stories. `h1` makes its title the page's. */
export const Unit = ({ title, href, h1, more, children, className = "" }: { title: ReactNode; href?: string; h1?: boolean; more?: string; children: ReactNode; className?: string }) => (
  <section className={`box ${className}`.trim()}><Heading href={href} h1={h1} more={more}>{title}</Heading>{children}</section>
);

export const Cover = ({ a, eager }: { a: Row; eager?: boolean }) =>
  <div className="cover"><img className={a.cover_h > a.cover_w ? "tall" : undefined} src={`/media/${a.cover_id}`} alt={a.cover_alt} width={a.cover_w} height={a.cover_h} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} /></div>;
/** What a photo shows and who took it. Creative Commons asks for a link to the licence as well. */
export const Caption = ({ a }: { a: Row }) => {
  if (!a.cover_credit && !a.cover_alt) return null;
  const label = general(a), credit = String(a.cover_credit ?? "").slice(label ? REPRESENTS.length : 0).replace(/^: /, ""), cc = /^(.*?)(CC BY(-SA)? (\d\.\d))(.*)$/.exec(credit), by = cc ? cc[1].replace(/, $/, "") : credit;
  return <figcaption>{label && `${REPRESENTS}। `}{a.cover_alt}{credit && <> ({a.cover_source ? <a href={a.cover_source} rel="noopener nofollow">{by}</a> : by}{cc && <>, <a href={`https://creativecommons.org/licenses/by${cc[3] ? "-sa" : ""}/${cc[4]}/`} rel="license noopener">{cc[2]}</a>{cc[5]}</>})</>}</figcaption>;
};
export const Time = ({ t }: { t: number }) => <time dateTime={new Date(t).toISOString()}>{agoHi(t)}</time>;
export const Clock = ({ t }: { t: number }) => <time className="clock" dateTime={new Date(t).toISOString()}>{clockHi(t)}</time>;
export const SaveButton = ({ id, on }: { id: number; on?: boolean }) => <button type="button" className="act" data-save={id} aria-pressed={on ? "true" : "false"}><Icon name="save" /><span>{on ? "सहेजी गई" : "सहेजें"}</span></button>;
export const ShareButton = ({ a }: { a: Row }) => <button type="button" className="act" data-share={`${config.siteUrl}/news/${a.slug}`} data-title={a.title}><Icon name="share" /><span>शेयर करें</span></button>;

type CardProps = { a: Row; size?: "lead" | "top" | "row" | "thumb" | "text"; level?: 2 | 3; cat?: boolean };
/** `lead` opens a page, `top` opens a panel, `row` is a story in a listing, `thumb` is a headline beside a small photo, `text` is a headline alone. */
export const Card = ({ a, size = "row", level = size === "row" || size === "lead" ? 2 : 3, cat = true }: CardProps) => (
  <article className={`card ${size}${a.cover_id ? "" : " plain"}`}>
    {a.cover_id && size !== "text" ? <a className="pic" href={`/news/${a.slug}`} tabIndex={-1} aria-hidden="true"><Cover a={a} eager={size === "lead"} /></a> : null}
    <div className="words">
      <H level={level} textWrap="pretty"><a href={`/news/${a.slug}`}>{a.title}</a></H>
      {a.dek && size !== "text" && size !== "thumb" && <p className="dek">{a.dek}</p>}
      {size !== "thumb" && <div className="meta">{cat && <a href={`/${a.category}`}>{a.cat_name}</a>}<Time t={a.published_at} />{(size === "row" || size === "lead") && <SaveButton id={a.id} />}</div>}
    </div>
  </article>
);
export const Ranked = ({ items }: { items: Row[] }) => <ol className="ranked">{items.map((a) => <li key={a.id}><Card a={a} size="text" /></li>)}</ol>;

export const Heading = ({ children, href, h1, more = "और देखें" }: { children: ReactNode; href?: string; h1?: boolean; more?: string }) => (
  <div className={h1 ? "head head-1" : "head"}><H level={h1 ? 1 : 2}>{href ? <a href={href}>{children}</a> : children}</H>{href && <a className="more" href={href} aria-label={typeof children === "string" ? `${children}: ${more}` : undefined}>{more}</a>}</div>
);

export const Ad = async ({ slot, user }: { slot: "home" | "feed" | "article" | "end"; user: Row | null }) => {
  const s = await settings();
  const id = s[`ads_slot_${slot}`];
  if (!adsReady(s) || !/^\d{6,16}$/.test(id) || atLeast(user, "writer")) return null;
  return (
    <aside className="ad" aria-label="विज्ञापन">
      <span>विज्ञापन</span>
      <ins className="adsbygoogle" style={{ display: "block" }} data-ad-client={s.ads_publisher} data-ad-slot={id} data-ad-format={slot === "article" ? "fluid" : "auto"} data-ad-layout={slot === "article" ? "in-article" : undefined} data-full-width-responsive="true"></ins>
    </aside>
  );
};

export const Pager = ({ base, page, more }: { base: string; page: number; more: boolean }) => {
  const link = (n: number) => `${base}${base.includes("?") ? "&" : "?"}page=${n}`;
  return page > 1 || more ? (
    <nav className="pager" aria-label="पन्ने">
      {page > 1 && <Button size="lg" label="नई ख़बरें" href={page === 2 ? base : link(page - 1)} />}
      {more && <Button size="lg" variant="primary" label="और पुरानी ख़बरें" href={link(page + 1)} />}
    </nav>
  ) : null;
};
