import type { Child, FC } from "hono/jsx";
import { raw } from "hono/html";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { config } from "../config.ts";
import { categories, settings, type Row } from "../db.ts";
import { atLeast } from "../lib/auth.ts";
import { agoHi, todayHi } from "../lib/text.ts";

const versions = new Map<string, string>();
/** Adds a content hash, so browsers can keep files forever and still see updates. */
export function asset(path: string): string {
  if (!versions.has(path)) versions.set(path, existsSync(`public${path}`) ? createHash("sha1").update(readFileSync(`public${path}`)).digest("hex").slice(0, 8) : "0");
  return `${path}?v=${versions.get(path)}`;
}

export interface PageProps {
  title: string; description?: string; path: string; user: Row | null; children?: Child;
  type?: "website" | "article"; image?: string; jsonLd?: object[]; noindex?: boolean; ads?: boolean; section?: string; article?: Row; prev?: string; next?: string;
}
export const Json: FC<{ data: object }> = ({ data }) => <script type="application/ld+json">{raw(JSON.stringify(data).replace(/</g, "\\u003c"))}</script>;

export const Page = async (p: PageProps) => {
  const s = await settings();
  const cats = await categories();
  const url = config.siteUrl + p.path;
  const hidden = p.noindex || s.noindex === "1";
  const title = p.path === "/" ? `${s.site_name}: ${s.tagline}` : `${p.title} | ${s.site_name}`;
  const desc = p.description || s.site_description;
  const image = p.image ? config.siteUrl + p.image : `${config.siteUrl}/og.png`;
  const adsOn = p.ads && s.ads_enabled === "1" && /^ca-pub-\d{16}$/.test(s.ads_publisher) && !atLeast(p.user, "writer");
  return (
    <>
      {raw("<!DOCTYPE html>")}
      <html lang="hi">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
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
          <meta name="theme-color" content="#4a1650" />
          <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
          <link rel="alternate" type="application/rss+xml" title={s.site_name} href="/rss.xml" />
          <link rel="preload" href="/fonts/anek-devanagari-devanagari-wght-normal.woff2" as="font" type="font/woff2" crossorigin="" />
          <link rel="stylesheet" href={asset("/css/site.css")} />
          <script src={asset("/js/theme.js")}></script>
          <script src={asset("/js/site.js")} defer></script>
          {adsOn && <script async src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${s.ads_publisher}`} crossorigin="anonymous"></script>}
          {p.jsonLd?.map((d) => <Json data={d} />)}
        </head>
        <body data-signed-in={p.user ? "1" : "0"} data-article={p.article?.id}>
          <a class="skip" href="#main">सीधे ख़बरों पर जाएं</a>
          <header class="mast">
            <div class="wrap mast-top">
              <span class="mast-date">{todayHi()}</span>
              <nav class="mast-tools" aria-label="खाता और खोज">
                <a href="/search">खोजें</a>
                <a href="/bookmarks">सहेजी ख़बरें</a>
                {atLeast(p.user, "writer") && <a href="/workspace">Workspace</a>}
                <a href={p.user ? "/account" : "/login"}>{p.user ? "मेरा खाता" : "लॉग इन"}</a>
                <button type="button" id="theme" aria-label="हल्का या गहरा रंग चुनें"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2" /><path d="M10 2a8 8 0 0 1 0 16z" fill="currentColor" /></svg></button>
              </nav>
            </div>
            <div class="mast-name"><div class="wrap"><a href="/">{s.site_name}</a></div></div>
          </header>
          <nav class="sections" aria-label="विषय">
            <div class="wrap">
              <a href="/latest" aria-current={p.path === "/latest" ? "page" : undefined}>ताज़ा</a>
              <a href="/trending" aria-current={p.path === "/trending" ? "page" : undefined}>ट्रेंडिंग</a>
              {cats.map((c) => <a href={`/${c.slug}`} style={`--c:${c.color}`} aria-current={p.section === c.slug ? "page" : undefined}>{c.name}</a>)}
            </div>
          </nav>
          <main id="main" class="wrap">{p.children}</main>
          <footer class="foot">
            <div class="wrap foot-grid">
              <div>
                <p class="foot-name">{s.site_name}</p>
                <p>{s.tagline}</p>
              </div>
              <NewsletterForm />
              <nav aria-label="साइट की जानकारी">
                <a href="/about">हमारे बारे में</a><a href="/contact">संपर्क</a><a href="/editorial-policy">संपादकीय नीति</a>
                <a href="/corrections">भूल सुधार</a><a href="/privacy">निजता नीति</a><a href="/terms">शर्तें</a><a href="/rss.xml">RSS</a>
              </nav>
            </div>
          </footer>
        </body>
      </html>
    </>
  );
};

export const NewsletterForm: FC = () => (
  <form class="nl" method="post" action="/newsletter">
    <label for="nl-email">सुबह की बड़ी ख़बरें ईमेल पर</label>
    <div class="row"><input id="nl-email" name="email" type="email" required autocomplete="email" placeholder="आपका ईमेल" /><button>जुड़ें</button></div>
    <input class="hp" name="website" tabindex={-1} autocomplete="off" aria-hidden="true" />
    <p class="small">जब चाहें, एक क्लिक में बंद करें। <a href="/privacy">निजता नीति</a></p>
  </form>
);

/** A photo when there is one, otherwise the category's first letter hanging from the top edge. */
export const Cover: FC<{ a: Row; eager?: boolean; cls?: string }> = ({ a, eager, cls }) => (
  <div class={`cover ${cls ?? ""}`} style={`--c:${a.cat_color}`}>
    {a.cover_id
      ? <img src={`/media/${a.cover_id}`} alt={a.cover_alt} width={a.cover_w} height={a.cover_h} loading={eager ? "eager" : "lazy"} fetchpriority={eager ? "high" : undefined} />
      : <span aria-hidden="true">{[...new Intl.Segmenter("hi", { granularity: "grapheme" }).segment(a.cat_name)][0].segment}</span>}
  </div>
);
export const Time: FC<{ t: number }> = ({ t }) => <time datetime={new Date(t).toISOString()}>{agoHi(t)}</time>;
const Sample: FC<{ a: Row }> = ({ a }) => (a.is_sample ? <span class="sample">नमूना</span> : null);

export const Card: FC<{ a: Row; size?: "lead" | "std" | "text" | "row"; h?: "h2" | "h3"; cat?: boolean }> = ({ a, size = "std", h = "h3", cat = true }) => {
  const H = h;
  return (
    <article class={`card ${size}`} style={`--c:${a.cat_color}`}>
      {size !== "text" && <a href={`/news/${a.slug}`} tabindex={-1} aria-hidden="true"><Cover a={a} eager={size === "lead"} /></a>}
      <div>
        <H><a href={`/news/${a.slug}`}>{a.title}</a></H>
        {(size === "lead" || size === "row") && a.dek && <p class="dek">{a.dek}</p>}
        <p class="meta">{cat && <a class="cat" href={`/${a.category}`}>{a.cat_name}</a>}<Time t={a.published_at} /><Sample a={a} /></p>
      </div>
    </article>
  );
};

export const Heading: FC<{ children?: Child; color?: string; href?: string; h1?: boolean }> = ({ children, color, href, h1 }) => {
  const H = h1 ? "h1" : "h2";
  return <div class={`rekha${h1 ? " big" : ""}`} style={color ? `--c:${color}` : undefined}><H>{href ? <a href={href}>{children}</a> : children}</H></div>;
};

export const Ad = async ({ slot, user }: { slot: "home" | "feed" | "article" | "end"; user: Row | null }) => {
  const s = await settings();
  const id = s[`ads_slot_${slot}`];
  if (s.ads_enabled !== "1" || !/^ca-pub-\d{16}$/.test(s.ads_publisher) || !/^\d{6,16}$/.test(id) || atLeast(user, "writer")) return null;
  return (
    <aside class={`ad ad-${slot}`} aria-label="विज्ञापन">
      <span>विज्ञापन</span>
      <ins class="adsbygoogle" style="display:block" data-ad-client={s.ads_publisher} data-ad-slot={id} data-ad-format={slot === "article" ? "fluid" : "auto"} data-ad-layout={slot === "article" ? "in-article" : undefined} data-full-width-responsive="true"></ins>
    </aside>
  );
};

export const Pager: FC<{ base: string; page: number; more: boolean }> = ({ base, page, more }) => {
  const link = (n: number) => `${base}${base.includes("?") ? "&" : "?"}page=${n}`;
  return page > 1 || more ? (
    <nav class="pager" aria-label="पन्ने">
      {page > 1 && <a class="btn ghost" href={page === 2 ? base : link(page - 1)}>नई ख़बरें</a>}
      {more && <a class="btn" href={link(page + 1)}>और पुरानी ख़बरें</a>}
    </nav>
  ) : null;
};
