import { config } from "../config.ts";
import { settings, type Row } from "../db.ts";
import { general } from "../lib/content.ts";
import { parseList, plain, words } from "../lib/text.ts";

const U = config.siteUrl;
export async function organization() {
  const s = await settings();
  return {
    "@context": "https://schema.org", "@type": "NewsMediaOrganization", "@id": `${U}/#org`, name: s.site_name, alternateName: s.site_name_hi, url: U,
    logo: { "@type": "ImageObject", url: `${U}/logo.png`, width: 512, height: 512 },
    ...(s.publisher_name ? { legalName: s.publisher_name } : {}), ...(s.contact_email ? { email: s.contact_email } : {}),
    publishingPrinciples: `${U}/terms`, correctionsPolicy: `${U}/corrections`,
  };
}
export async function website() {
  const s = await settings();
  return {
    "@context": "https://schema.org", "@type": "WebSite", "@id": `${U}/#site`, url: U, name: s.site_name, alternateName: s.site_name_hi, inLanguage: "hi-IN", publisher: { "@id": `${U}/#org` },
    potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${U}/search?q={search_term_string}` }, "query-input": "required name=search_term_string" },
  };
}
export const breadcrumbs = (items: [string, string][]) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: [["होम", "/"] as [string, string], ...items].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: U + path })),
});
export const itemList = (items: Row[]) => ({
  "@context": "https://schema.org", "@type": "ItemList", itemListElement: items.map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${U}/news/${a.slug}`, name: a.title })),
});
export const person = (u: Row) => ({ "@context": "https://schema.org", "@type": "ProfilePage", mainEntity: { "@type": "Person", name: u.name, url: `${U}/author/${u.slug}`, description: u.bio, worksFor: { "@id": `${U}/#org` } } });
export async function newsArticle(a: Row) {
  const s = await settings();
  return {
    "@context": "https://schema.org", "@type": "NewsArticle", mainEntityOfPage: `${U}/news/${a.slug}`, headline: a.title, description: a.seo_description || a.dek,
    image: [a.cover_id && !general(a) ? `${U}/media/${a.cover_id}` : `${U}/og.png`], datePublished: new Date(a.published_at).toISOString(), dateModified: new Date(a.updated_at).toISOString(),
    author: a.author_slug ? { "@type": "Person", name: a.author_name, url: `${U}/author/${a.author_slug}` } : { "@type": "Organization", name: s.desk_name, url: `${U}/author/desk` },
    publisher: { "@id": `${U}/#org`, "@type": "NewsMediaOrganization", name: s.site_name, url: U, logo: { "@type": "ImageObject", url: `${U}/logo.png`, width: 512, height: 512 } }, articleSection: a.cat_name, keywords: parseList(a.tags).join(", "), inLanguage: "hi-IN", isAccessibleForFree: true, wordCount: words(plain(a.body)).length,
  };
}
