import { assetVersion } from "#platform";
import type { ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Card as Surface } from "@astryxdesign/core/Card";
import { Heading as H } from "@astryxdesign/core/Heading";
import { Theme } from "@astryxdesign/core/theme";
import { config } from "../config.ts";
import { all, categories, settings, type Row } from "../db.ts";
import { trending } from "../lib/content.ts";
import { atLeast } from "../lib/auth.ts";
import { agoHi } from "../lib/text.ts";
import { khabarTheme } from "../theme/khabar.js";
import { Trap } from "./form.tsx";
import { Disc, Icon, type IconName } from "./icons.tsx";

export const asset = (path: string) => `${path}?v=${assetVersion(path)}`;
export const Raw = ({ html, className }: { html: string; className?: string }) => <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
const Json = ({ data }: { data: object }) => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;

export interface PageProps {
  title: string; description?: string; path: string; user: Row | null; children?: ReactNode;
  type?: "website" | "article"; image?: string; jsonLd?: object[]; noindex?: boolean; ads?: boolean; section?: string; article?: Row; prev?: string; next?: string;
  /** What stands above the usual side column, or `false` for a page without one. */
  rail?: ReactNode | false;
}
const adsReady = (s: Record<string, string>) => s.ads_enabled === "1" && /^ca-pub-\d{16}$/.test(s.ads_publisher);

const Logo = ({ name }: { name: string }) => <a className="logo" href="/"><img src="/favicon.svg" alt="" width="40" height="40" />{name}</a>;

export const Page = async (p: PageProps) => {
  const s = await settings();
  const cats = await categories();
  const url = config.siteUrl + p.path;
  const hidden = p.noindex || s.noindex === "1";
  const title = p.path === "/" ? `${s.site_name}: ${s.tagline}` : `${p.title} | ${s.site_name}`;
  const desc = p.description || s.site_description;
  const image = p.image ? config.siteUrl + p.image : `${config.siteUrl}/og.png`;
  const adsOn = p.ads && adsReady(s) && !atLeast(p.user, "writer");
  const here = (path: string) => (p.path === path ? "page" as const : undefined);
  const tabs: [string, string, IconName][] = [["/", "होम", "home"], ["/latest", "ताज़ा", "clock"], ["/trending", "ट्रेंडिंग", "trend"], ["/bookmarks", "सहेजी", "save"], [p.user ? "/account" : "/login", p.user ? "खाता" : "लॉग इन", "user"]];
  const go = (href: string, label: string, icon: ReactNode, on: boolean) => <a key={href} href={href} aria-current={on ? "page" : undefined}>{icon}<span>{label}</span></a>;
  const hot = p.rail === false ? [] : (await trending(6)).filter((a) => a.id !== p.article?.id).slice(0, 5);
  // Lets the save buttons on every card start in the right state.
  const saved = p.user ? (await all("select article_id id from bookmarks where user_id=? order by created_at desc limit 200", p.user.id)).map((r) => r.id).join(",") : undefined;
  const foot = <Foot s={s} />;
  return (
    <html lang="hi" data-astryx-theme="khabar">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{title}</title>
        <meta name="description" content={desc} />
        <meta name="robots" content={hidden ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1"} />
        <link rel="canonical" href={url} />
        {p.prev && <link rel="prev" href={config.siteUrl + p.prev} />}
        {p.next && <link rel="next" href={config.siteUrl + p.next} />}
        <meta property="og:site_name" content={s.site_name} />
        <meta property="og:locale" content="hi_IN" />
        <meta property="og:type" content={p.type ?? "website"} />
        <meta property="og:title" content={p.title} />
        <meta property="og:description" content={desc} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={image} />
        <meta name="twitter:card" content="summary_large_image" />
        {p.article && <meta property="article:published_time" content={new Date(p.article.published_at).toISOString()} />}
        {p.article && <meta property="article:modified_time" content={new Date(p.article.updated_at).toISOString()} />}
        <meta name="theme-color" content="#0064e0" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="alternate" type="application/rss+xml" title={s.site_name} href="/rss.xml" />
        <link rel="preload" href="/fonts/mukta-devanagari-700-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/mukta-devanagari-400-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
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
          <header className="top">
            <div className="bar">
              <Logo name={s.site_name} />
              <form className="find" action="/search" role="search"><Icon name="search" /><input type="search" name="q" aria-label="ख़बर खोजें" placeholder="ख़बर खोजें" /></form>
              <div className="bar-end">
                <a className="round only-small" href="/search" aria-label="खोजें"><Icon name="search" /></a>
                <button type="button" className="round" id="theme" aria-label="हल्का या गहरा रंग चुनें"><Icon name="contrast" /></button>
                <a className="round only-wide" href="/bookmarks" aria-label="सहेजी ख़बरें"><Icon name="save" /></a>
                {atLeast(p.user, "writer") && <span className="only-wide"><Button label="Workspace" href="/workspace" variant="secondary" /></span>}
                <span className="only-wide">{p.user ? <Avatar name={p.user.name} href="/account" alt="मेरा खाता" tooltip={false} size={40} /> : <Button label="लॉग इन" href="/login" variant="primary" />}</span>
              </div>
            </div>
            <nav className="chips" aria-label="विषय चुनें">
              <a href="/" aria-current={here("/")}>होम</a>
              <a href="/latest" aria-current={here("/latest")}>ताज़ा</a>
              {cats.map((c) => <a key={c.slug} href={`/${c.slug}`} aria-current={p.section === c.slug ? "page" : undefined}>{c.name}</a>)}
              <a href="/trending" aria-current={here("/trending")}>ट्रेंडिंग</a>
            </nav>
          </header>
          <div className={p.rail === false ? "shell no-rail" : "shell"}>
            <nav className="side" aria-label="विषय">
              {go("/", "होम", <Icon name="home" />, p.path === "/")}
              {go("/latest", "ताज़ा ख़बरें", <Icon name="clock" />, p.path === "/latest")}
              {go("/trending", "ट्रेंडिंग", <Icon name="trend" />, p.path === "/trending")}
              {go("/bookmarks", "सहेजी ख़बरें", <Icon name="save" />, p.path === "/bookmarks")}
              {go("/series", "सीरीज़", <Icon name="layers" />, p.path === "/series")}
              <h2>विषय</h2>
              {cats.map((c) => go(`/${c.slug}`, c.name, <Disc section={c.slug} />, p.section === c.slug))}
            </nav>
            <main id="main">{p.children}</main>
            {p.rail === false ? foot : (
              <aside className="rail" aria-label="और ख़बरें">
                {p.rail}
                {hot.length > 2 && <Unit title="सबसे ज़्यादा पढ़ी गईं" href="/trending"><ol className="ranked">{hot.map((a) => <li key={a.id}><Card a={a} size="text" /></li>)}</ol></Unit>}
                <Unit title="न्यूज़लेटर"><p className="soft">सुबह की बड़ी ख़बरें एक ईमेल में।</p><NewsletterForm /></Unit>
                {foot}
              </aside>
            )}
          </div>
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

const Foot = ({ s }: { s: Record<string, string> }) => (
  <footer className="foot">
    <nav aria-label="साइट की जानकारी"><a href="/about">हमारे बारे में</a><a href="/contact">संपर्क</a><a href="/editorial-policy">संपादकीय नीति</a><a href="/corrections">भूल सुधार</a><a href="/privacy">निजता नीति</a><a href="/terms">शर्तें</a><a href="/rss.xml">RSS</a></nav>
    <p>{s.site_name}: {s.tagline}</p>
  </footer>
);

/** A titled card holding a short list or a form. */
export const Unit = ({ title, href, children }: { title: ReactNode; href?: string; children: ReactNode }) => (
  <Surface className="unit" padding={5}><Heading href={href}>{title}</Heading>{children}</Surface>
);

export const Cover = ({ a, eager }: { a: Row; eager?: boolean }) => (
  <div className="cover"><img src={`/media/${a.cover_id}`} alt={a.cover_alt} width={a.cover_w} height={a.cover_h} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} /></div>
);
export const Time = ({ t }: { t: number }) => <time dateTime={new Date(t).toISOString()}>{agoHi(t)}</time>;
export const SaveButton = ({ id, on }: { id: number; on?: boolean }) => <button type="button" className="act" data-save={id} aria-pressed={on ? "true" : "false"}><Icon name="save" /><span>{on ? "सहेजी गई" : "सहेजें"}</span></button>;
export const ShareButton = ({ a }: { a: Row }) => <button type="button" className="act" data-share={`${config.siteUrl}/news/${a.slug}`} data-title={a.title}><Icon name="share" /><span>शेयर करें</span></button>;

type CardProps = { a: Row; size?: "lead" | "post" | "text"; level?: 2 | 3; cat?: boolean };
/** `lead` opens the home page, `post` is a story in the feed, `text` is a line in a list. */
export const Card = ({ a, size = "post", level = size === "text" ? 3 : 2, cat = true }: CardProps) => {
  const title = <H level={level} textWrap="pretty"><a href={`/news/${a.slug}`}>{a.title}</a></H>;
  if (size === "text") return <article className="line">{title}<p className="soft">{cat && <><a href={`/${a.category}`}>{a.cat_name}</a>, </>}<Time t={a.published_at} /></p></article>;
  const lead = size === "lead";
  return (
    <Surface padding={0} className={`post${lead ? " lead" : ""}${a.cover_id ? "" : " plain"}`}>
      <article>
        <div className="by"><Disc section={a.category} /><div><a href={`/${a.category}`}>{a.cat_name}</a><Time t={a.published_at} /></div></div>
        <div className="words">{title}{a.dek && <p>{a.dek}</p>}</div>
        {a.cover_id ? <Cover a={a} eager={lead} /> : null}
        <div className="acts"><SaveButton id={a.id} /><ShareButton a={a} /></div>
      </article>
    </Surface>
  );
};

export const Heading = ({ children, href, h1, more = "सभी देखें" }: { children: ReactNode; href?: string; h1?: boolean; more?: string }) => (
  <div className={h1 ? "head head-1" : "head"}><H level={h1 ? 1 : 2}>{children}</H>{href && <Button variant="ghost" label={more} href={href} />}</div>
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
