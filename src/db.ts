import { createTables, execute } from "#platform";
import { EDITOR_BRIEF, withAdded } from "./agent/brief.ts";
import { PIB_FEEDS } from "./agent/pib.ts";
import type { Value } from "./types.ts";

export type Row = Record<string, any>;

export const all = async <T = Row>(sql: string, ...args: Value[]): Promise<T[]> => (await execute(sql, args)).rows as T[];
export const one = async <T = Row>(sql: string, ...args: Value[]): Promise<T | undefined> => (await all<T>(sql, ...args))[0];
export async function run(sql: string, ...args: Value[]) {
  const { changes, id } = await execute(sql, args);
  return { changes, id };
}
export const now = () => Date.now();

const SCHEMA = `
create table if not exists settings (key text primary key, value text not null);

create table if not exists users (
  id integer primary key, email text not null unique, name text not null default '',
  password_hash text, google_sub text unique, role text not null default 'reader',
  slug text unique, bio text not null default '', country text not null default '', occupation text not null default '',
  topics text not null default '[]', email_verified integer not null default 0, terms_at integer,
  disabled integer not null default 0, created_at integer not null, last_login_at integer
);
create table if not exists sessions (
  token_hash text primary key, user_id integer not null references users(id) on delete cascade,
  created_at integer not null, expires_at integer not null
);
create table if not exists codes (
  id integer primary key, email text not null, purpose text not null, code_hash text not null,
  attempts integer not null default 0, expires_at integer not null, created_at integer not null
);
create index if not exists codes_email on codes(email, purpose);
create table if not exists limits (
  key text primary key, n integer not null, until integer not null
);
create table if not exists invites (
  token_hash text primary key, email text not null, role text not null, invited_by integer,
  expires_at integer not null, used_at integer, created_at integer not null
);

create table if not exists categories (
  slug text primary key, name text not null, color text not null, blurb text not null default '', position integer not null default 0
);
create table if not exists series (
  id integer primary key, slug text not null unique, title text not null, description text not null default '', created_at integer not null
);
create table if not exists articles (
  id integer primary key, slug text not null unique, title text not null, dek text not null default '',
  body text not null default '', key_points text not null default '[]',
  category text not null references categories(slug), series_id integer references series(id) on delete set null,
  author_id integer references users(id) on delete set null, reviewer_id integer references users(id) on delete set null,
  cover_id integer references media(id) on delete set null, tags text not null default '[]',
  seo_title text not null default '', seo_description text not null default '',
  status text not null default 'draft', origin text not null default 'human', is_sample integer not null default 0,
  no_ads integer not null default 0, featured integer not null default 0, review_note text not null default '',
  checks text not null default '{}', cluster_id integer,
  version integer not null default 1,
  created_at integer not null, updated_at integer not null, published_at integer, publish_at integer
);
create index if not exists articles_pub on articles(status, published_at desc);
create index if not exists articles_cat on articles(category, status, published_at desc);
-- Every start of the site looks up articles by story. Without this it reads the whole table once for each story.
create index if not exists articles_cluster on articles(cluster_id);
create table if not exists versions (
  id integer primary key, article_id integer not null references articles(id) on delete cascade,
  user_id integer, label text not null default '', snapshot text not null, created_at integer not null
);
create index if not exists versions_article on versions(article_id, id desc);
create table if not exists corrections (
  id integer primary key, article_id integer not null references articles(id) on delete cascade,
  note text not null, user_id integer, created_at integer not null
);
create virtual table if not exists article_fts using fts5(
  title, dek, body, tags, tokenize="unicode61 remove_diacritics 0 categories 'L* N* Co Mn Mc'"
);

create table if not exists media (
  id integer primary key, mime text not null, bytes blob not null, width integer, height integer, size integer not null,
  alt text not null default '', credit text not null default '', source text not null default '', name text not null default '', user_id integer, created_at integer not null
);
create table if not exists bookmarks (
  user_id integer not null references users(id) on delete cascade, article_id integer not null references articles(id) on delete cascade,
  created_at integer not null, primary key(user_id, article_id)
);
create table if not exists subscribers (
  id integer primary key, email text not null unique, status text not null default 'pending',
  token text not null unique, created_at integer not null, confirmed_at integer
);
create table if not exists newsletters (
  id integer primary key, subject text not null, html text not null, sent_count integer not null default 0,
  failed_count integer not null default 0, user_id integer, created_at integer not null
);
create table if not exists outbox (
  id integer primary key, to_email text not null, subject text not null, body text not null, status text not null,
  error text not null default '', created_at integer not null
);
create table if not exists messages (
  id integer primary key, name text not null, email text not null, topic text not null, body text not null,
  handled integer not null default 0, created_at integer not null
);

create table if not exists notes (
  id integer primary key, article_id integer not null, user_id integer, body text not null, created_at integer not null
);
create index if not exists notes_article on notes(article_id, id);
create table if not exists assignments (
  id integer primary key, title text not null, details text not null default '', category text not null default '',
  assignee_id integer, due_day text not null default '', article_id integer, done integer not null default 0,
  created_by integer, created_at integer not null
);
create table if not exists editing (
  article_id integer not null, user_id integer not null, at integer not null, primary key(article_id, user_id)
);

create table if not exists views (
  day text not null, article_id integer not null, count integer not null default 0, primary key(day, article_id)
);
create table if not exists page_views (
  day text not null, path text not null, referrer text not null default '', count integer not null default 0, primary key(day, path, referrer)
);
create table if not exists audit (
  id integer primary key, user_id integer, action text not null, target text not null default '', detail text not null default '', created_at integer not null
);

create table if not exists feeds (
  id integer primary key, outlet text not null, url text not null unique, category text not null default '',
  enabled integer not null default 1, read_pages integer not null default 0, official integer not null default 0,
  last_fetch_at integer, last_ok_at integer, last_error text not null default '', last_count integer not null default 0
);
create table if not exists items (
  id integer primary key, feed_id integer not null references feeds(id) on delete cascade, outlet text not null, url text not null unique,
  title text not null, summary text not null default '', body text not null default '', page_status text not null default '', images text not null default '[]',
  published_at integer not null, fetched_at integer not null, cluster_id integer
);
create index if not exists items_cluster on items(cluster_id);
create index if not exists items_time on items(published_at desc);
create index if not exists items_fetched on items(fetched_at);
-- Links of deleted reports, so a feed that still lists one does not bring it back as news.
create table if not exists seen (url text primary key, at integer not null) without rowid;
-- The cleanup every five minutes looks for old links. Without this it reads the whole list each time.
create index if not exists seen_at on seen(at);
create table if not exists clusters (
  id integer primary key, title text not null, outlets integer not null default 1, status text not null default 'new',
  article_id integer, note text not null default '', split integer not null default 0, created_at integer not null, updated_at integer not null
);
create table if not exists agent_runs (
  id integer primary key, started_at integer not null, finished_at integer, trigger text not null,
  fetched integer not null default 0, new_items integer not null default 0, drafted integer not null default 0,
  published integer not null default 0, log text not null default ''
);
-- What auto-publish decided about each AI draft, newest decision only.
create table if not exists auto_decisions (
  article_id integer primary key, state text not null, reasons text not null default '[]', publish_at integer, at integer not null
);
create table if not exists ai_usage (day text not null, model text not null, calls integer not null default 0, cost real not null default 0, primary key(day, model));
`;

/** The colour is a tint name from the theme: it sets the section's label, panel and cover art. */
export const CATEGORIES = [
  ["desh", "देश", "orange", "भारत भर की बड़ी ख़बरें"],
  ["duniya", "दुनिया", "blue", "दुनिया भर की घटनाएं, भारत के नज़रिए से"],
  ["rajniti", "राजनीति", "red", "संसद, सरकार, चुनाव और दल"],
  ["karobar", "कारोबार", "green", "बाज़ार, बचत, टैक्स और नौकरी की अर्थव्यवस्था"],
  ["khel", "खेल", "cyan", "क्रिकेट से कबड्डी तक"],
  ["manoranjan", "मनोरंजन", "pink", "सिनेमा, संगीत और ओटीटी"],
  ["tech", "टेक", "purple", "मोबाइल, इंटरनेट और विज्ञान"],
  ["shiksha", "शिक्षा", "yellow", "परीक्षा, नतीजे और करियर"],
  ["sehat", "सेहत", "teal", "स्वास्थ्य की समझदार जानकारी"],
] as const;

export const DEFAULTS: Record<string, string> = {
  site_name: "Latest News",
  site_name_hi: "लेटेस्ट न्यूज़",
  tagline: "दिन भर की ज़रूरी ख़बरें, साफ़ हिंदी में",
  site_description: "देश, दुनिया, राजनीति, कारोबार, खेल और टेक की ताज़ा ख़बरें और आसान भाषा में पूरी जानकारी।",
  desk_name: "न्यूज़ डेस्क",
  breaking_text: "", breaking_article: "", breaking_until: "0",
  contact_email: "", publisher_name: "", publisher_address: "", grievance_name: "", grievance_email: "",
  show_sources: "0", show_ai_label: "0", noindex: "0",
  ads_enabled: "0", ads_publisher: "", ads_slot_home: "", ads_slot_feed: "", ads_slot_article: "", ads_slot_end: "",
  agent_enabled: "0", agent_interval_min: "60", agent_min_outlets: "2", agent_window_hours: "20", agent_keep_hours: "20", agent_drafts_per_run: "3",
  agent_model_facts: "gemini-3.1-flash-lite", agent_model_write: "gemini-3.5-flash", agent_daily_calls: "20", agent_daily_calls_facts: "200",
  agent_ai: "cloudflare", agent_claude_cents: "50", agent_cf_neurons: "2500",
  agent_sources: "official_first", agent_words: "650", agent_min_words: "250", agent_use_single: "1", agent_brief: EDITOR_BRIEF, photo_release: "1", photo_source: "1", photo_commons: "1", photo_subject: "1",
  similarity_run_words: "9", similarity_overlap_pct: "12",
  autopublish: "0", autopublish_mode: "live", autopublish_paused_until: "0", autopublish_source: "official",
  autopublish_min_outlets: "3", autopublish_daily: "5", autopublish_gap_min: "30", autopublish_delay_min: "15", autopublish_from: "6", autopublish_to: "23",
  autopublish_min_words: "350", autopublish_photo: "0", autopublish_hold_single: "1", autopublish_hold: '["court","health_advice","election"]', autopublish_block_words: "", autopublish_categories: "[]",
};

/** Only feeds whose addresses were found listed publicly. Editors can add more in Admin. */
const FEEDS = [
  ["आज तक", "https://www.aajtak.in/rssfeeds/?id=home"],
  ["नवभारत टाइम्स", "https://navbharattimes.indiatimes.com/langapi/sitemap/gstandrssfeed.xml"],
  ["न्यूज़18 हिंदी", "https://hindi.news18.com/rss/khabar/nation/nation.xml"],
  ["अमर उजाला", "https://www.amarujala.com/rss/breaking-news.xml"],
  ["NDTV इंडिया", "https://feeds.feedburner.com/ndtvkhabar-latest"],
  ["TV9 भारतवर्ष", "https://www.tv9hindi.com/feed"],
  ["वनइंडिया हिंदी", "https://hindi.oneindia.com/rss/hindi-news-fb.xml"],
];

/* The Press Information Bureau lets anyone reuse its material when the source is named: https://pib.gov.in/Content/102_2_Copyright-Policy.aspx. Its feeds are in agent/pib.ts. */
let cache: Record<string, string> | null = null;
export async function settings(): Promise<Record<string, string>> {
  if (!cache) {
    cache = { ...DEFAULTS };
    for (const r of await all("select key, value from settings")) cache[r.key] = r.value;
  }
  return cache;
}
export async function setSetting(key: string, value: string) {
  await run("insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value", key, value);
  if (cache) cache[key] = value;
}

let cats: Row[] | null = null;
export async function categories(): Promise<Row[]> {
  return (cats ??= await all("select * from categories order by position, slug"));
}
/** Call after changing a section, so every page sees it. */
export const forgetCategories = () => { cats = null; };

/** Adds a column to a table that an earlier version of the site made. */
async function addColumn(table: string, column: string, type: string) {
  if (!(await all(`pragma table_info(${table})`)).some((c) => c.name === column)) await run(`alter table ${table} add column ${column} ${type}`);
}
export async function migrate() {
  await createTables(SCHEMA);
  await addColumn("media", "source", "text not null default ''");
  await addColumn("feeds", "official", "integer not null default 0");
  await addColumn("items", "images", "text not null default '[]'");
  await addColumn("ai_usage", "cost", "real not null default 0");
  await addColumn("articles", "photo_after", "integer not null default 0");
  await addColumn("clusters", "split", "integer not null default 0");
  if (!(await one("select 1 from categories"))) {
    for (const [i, c] of CATEGORIES.entries()) await run("insert into categories(slug,name,color,blurb,position) values(?,?,?,?,?)", ...c, i);
  }
  if (!(await one("select 1 from settings where key='feeds_seeded'"))) {
    for (const [outlet, url] of FEEDS) await run("insert or ignore into feeds(outlet,url) values(?,?)", outlet, url);
    await setSetting("feeds_seeded", "1");
  }
  if (!(await one("select 1 from settings where key='official_seeded'"))) {
    // Paused at first: the bureau's firewall refuses the agent's name. An admin can resume each one.
    for (const [outlet, url] of PIB_FEEDS) await run("insert or ignore into feeds(outlet,url,official,enabled) values(?,?,1,0)", outlet, url);
    // The owner asked for every source to be read in full. robots.txt and paid pages are still respected, and each outlet has a switch.
    await run("update feeds set read_pages=1");
    // Auto-publish has new rules, so it starts off and the owner switches it on.
    await setSetting("autopublish", "0");
    await setSetting("official_seeded", "1");
  }
  if (!(await one("select 1 from settings where key='thin_retried'"))) {
    // The first agent left these after seeing only the feeds' short summaries. Now it reads whole pages.
    await run("update clusters set status='new',note='' where status='thin'");
    await setSetting("thin_retried", "1");
  }
  // A rewrite that was cut off could leave a story without its draft. The two are joined again.
  const lost = "select max(id) from articles where cluster_id=clusters.id and status<>'archived'";
  await run(`update clusters set status='drafted',article_id=(${lost}) where article_id is null and (${lost}) is not null`);
  // Once: searches again for stories that earlier versions of the photo search left without one.
  if ((await one("select value from settings where key='photo_round'"))?.value !== "3") {
    await run("update articles set photo_after=0 where cover_id is null and photo_after<9e15");
    await setSetting("photo_round", "3");
  }
  if (!(await one("select 1 from settings where key='hours_20'"))) {
    // The owner wants only the latest news: 20 hours in place of a day.
    await setSetting("agent_keep_hours", "20"); await setSetting("agent_window_hours", "20"); await setSetting("hours_20", "1");
  }
  if (!(await one("select 1 from settings where key='writer_cloudflare'"))) {
    // The owner asked for Cloudflare's AI to write. Without it, the site uses whichever other AI has a key.
    await setSetting("agent_ai", "cloudflare"); await setSetting("writer_cloudflare", "1");
  }
  const briefRound = (await one("select value from settings where key='owner_brief'"))?.value;
  if (briefRound === "2") {
    // The owner added three rules. Whatever else the brief says stays as it is.
    const old = (await one("select value from settings where key='agent_brief'"))?.value;
    if (old) await setSetting("agent_brief", withAdded(old));
    await setSetting("owner_brief", "3");
  } else if (briefRound !== "3") {
    // The owner wrote a second prompt, with a shorter length. The brief that was in use is kept in case it is wanted back.
    const old = (await one("select value from settings where key='agent_brief'"))?.value;
    if (old && old !== EDITOR_BRIEF) await setSetting("agent_brief_before", old);
    await setSetting("agent_brief", EDITOR_BRIEF); await setSetting("agent_words", DEFAULTS.agent_words);
    await setSetting("owner_brief", "3");
  }
}

export async function audit(userId: number | null, action: string, target = "", detail = "") {
  await run("insert into audit(user_id,action,target,detail,created_at) values(?,?,?,?,?)", userId, action, target, detail, now());
}
