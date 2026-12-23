import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card as Surface } from "@astryxdesign/core/Card";
import { Heading as H } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Theme } from "@astryxdesign/core/theme";
import { config } from "../config.ts";
import { categories, settings, type Row } from "../db.ts";
import { atLeast } from "../lib/auth.ts";
import { agoHi } from "../lib/text.ts";
import { khabarTheme } from "../theme/khabar.js";
import { Art } from "./art.tsx";
import { Trap } from "./form.tsx";
import { Icon, type IconName } from "./icons.tsx";

const versions = new Map<string, string>();
/** Adds a content hash, so browsers can keep files forever and still see updates. */
export function asset(path: string): string {
  if (!versions.has(path)) versions.set(path, existsSync(`public${path}`) ? createHash("sha1").update(readFileSync(`public${path}`)).digest("hex").slice(0, 8) : "0");
  return `${path}?v=${versions.get(path)}`;
}
export const Raw = ({ html, className }: { html: string; className?: string }) => <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
const Json = ({ data }: { data: object }) => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;

export interface PageProps {
  title: string; description?: string; path: string; user: Row | null; children?: ReactNode;
  type?: "website" | "article"; image?: string; jsonLd?: object[]; noindex?: boolean; ads?: boolean; section?: string; article?: Row; prev?: string; next?: string;
}
const adsReady = (s: Record<string, string>) => s.ads_enabled === "1" && /^ca-pub-\d{16}$/.test(s.ads_publisher);

const Logo = ({ name }: { name: string }) => <a className="logo" href="/"><img src="/favicon.svg" alt="" width="36" height="36" /><span>{name}</span></a>;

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
        <meta name="theme-color" content="#c8105a" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="alternate" type="application/rss+xml" title={s.site_name} href="/rss.xml" />
        <link rel="preload" href="/fonts/poppins-devanagari-600-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/mukta-devanagari-400-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="stylesheet" href={asset("/css/site.css")} />
        <script src={asset("/js/theme.js")}></script>
        <script src={asset("/js/site.js")} defer></script>
        {adsOn && <script async src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${s.ads_publisher}`} crossOrigin="anonymous"></script>}
        {p.jsonLd?.map((d, i) => <Json key={i} data={d} />)}
      </head>
      <body data-signed-in={p.user ? "1" : "0"} data-article={p.article?.id}>
        <Theme theme={khabarTheme}>
          <a className="skip" href="#main">सीधे ख़बरों पर जाएं</a>
          {p.type === "article" && <div className="progress" aria-hidden="true"></div>}
          <header className="top">
            <div className="wrap bar">
              <Logo name={s.site_name} />
              <form className="find" action="/search" role="search"><Icon name="search" /><input type="search" name="q" aria-label="ख़बर खोजें" placeholder="ख़बर, जगह या नाम खोजें" /></form>
              <div className="bar-end">
                <a className="round only-small" href="/search" aria-label="खोजें"><Icon name="search" /></a>
                <button type="button" className="round" id="theme" aria-label="हल्का या गहरा रंग चुनें"><Icon name="contrast" /></button>
                <a className="round only-wide" href="/bookmarks" aria-label="सहेजी ख़बरें"><Icon name="save" /></a>
                {atLeast(p.user, "writer") && <span className="only-wide"><Button label="Workspace" href="/workspace" variant="secondary" /></span>}
                <span className="only-wide"><Button label={p.user ? "मेरा खाता" : "लॉग इन"} href={p.user ? "/account" : "/login"} variant={p.user ? "secondary" : "primary"} /></span>
              </div>
            </div>
            <nav className="wrap chips" aria-label="विषय">
              <a href="/latest" aria-current={here("/latest")}>ताज़ा</a>
              <a href="/trending" aria-current={here("/trending")}>ट्रेंडिंग</a>
              {cats.map((c) => <a key={c.slug} href={`/${c.slug}`} className={`t-${c.color}`} aria-current={p.section === c.slug ? "page" : undefined}>{c.name}</a>)}
            </nav>
          </header>
          <main id="main" className="wrap">{p.children}</main>
          <footer className="foot">
            <div className="wrap">
              <div className="join">
                <div><H level={2}>दिन की शुरुआत साफ़ ख़बरों से</H><Text as="p" color="inherit">सुबह की बड़ी ख़बरें एक ईमेल में।</Text></div>
                <NewsletterForm />
              </div>
              <div className="foot-row">
                <Logo name={s.site_name} />
                <nav aria-label="साइट की जानकारी">
                  <a href="/about">हमारे बारे में</a><a href="/contact">संपर्क</a><a href="/editorial-policy">संपादकीय नीति</a>
                  <a href="/corrections">भूल सुधार</a><a href="/privacy">निजता नीति</a><a href="/terms">शर्तें</a><a href="/series">सीरीज़</a><a href="/rss.xml">RSS</a>
                </nav>
              </div>
            </div>
          </footer>
          <nav className="tabbar" aria-label="मुख्य मेन्यू">{tabs.map(([href, label, icon]) => <a key={href} href={href} aria-current={here(href)}><Icon name={icon} /><span>{label}</span></a>)}</nav>
        </Theme>
      </body>
    </html>
  );
};

export const NewsletterForm = () => (
  <form className="nl" method="post" action="/newsletter">
    <div className="nl-row"><input name="email" type="email" required autoComplete="email" aria-label="आपका ईमेल" placeholder="आपका ईमेल" /><button>जुड़ें</button></div>
    <Trap />
    <p>जब चाहें, बंद करें। <a href="/privacy">निजता नीति</a></p>
  </form>
);

/** A photo when there is one, otherwise the section's drawing. */
export const Cover = ({ a, eager }: { a: Row; eager?: boolean }) => (
  <div className={`cover t-${a.cat_color}`}>
    {a.cover_id
      ? <img src={`/media/${a.cover_id}`} alt={a.cover_alt} width={a.cover_w} height={a.cover_h} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} />
      : <Art category={a.category} seed={a.id} />}
  </div>
);
export const Time = ({ t }: { t: number }) => <time dateTime={new Date(t).toISOString()}>{agoHi(t)}</time>;

const Meta = ({ a, cat = true }: { a: Row; cat?: boolean }) => (
  <div className="meta">{cat && <a className={`cat t-${a.cat_color}`} href={`/${a.category}`}>{a.cat_name}</a>}<Time t={a.published_at} />{a.is_sample ? <Badge label="नमूना" /> : null}</div>
);
type CardProps = { a: Row; size?: "lead" | "std" | "text" | "row"; level?: 2 | 3; cat?: boolean };
export const Card = ({ a, size = "std", level = 3, cat = true }: CardProps) => {
  const title = <H level={level} textWrap={size === "text" ? "pretty" : "balance"}><a href={`/news/${a.slug}`}>{a.title}</a></H>;
  if (size === "text") return <article className="story-text">{title}<Meta a={a} cat={cat} /></article>;
  if (size === "row") return (
    <article className="story-row"><Cover a={a} /><div>{title}{a.dek && <Text as="p" color="secondary" maxLines={2} hasTruncateTooltip={false}>{a.dek}</Text>}<Meta a={a} cat={cat} /></div></article>
  );
  if (size === "lead") return (
    <Surface className={`story-lead t-${a.cat_color}`} padding={0}><Cover a={a} eager /><div className="lead-body">{title}{a.dek && <Text as="p" type="large" color="inherit">{a.dek}</Text>}<Meta a={a} cat={cat} /></div></Surface>
  );
  return <Surface className="story-card" padding={0}><Cover a={a} /><div className="card-body">{title}<Meta a={a} cat={cat} /></div></Surface>;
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
