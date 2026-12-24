import { fold, words } from "./words.ts";
import sanitizeHtml from "sanitize-html";
export { fold, words };

/* ---------- Devanagari helpers ---------- */

const CONS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h", ळ: "l",
};
const NUKTA: Record<string, string> = { क: "q", ख: "kh", ग: "g", ज: "z", फ: "f", ड: "d", ढ: "dh" };
const VOW: Record<string, string> = { अ: "a", आ: "aa", इ: "i", ई: "i", उ: "u", ऊ: "u", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऍ: "e" };
const MAT: Record<string, string> = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e" };

/** Readable Latin spelling of Hindi, for URLs. Drops the silent final "a". */
export function transliterate(input: string): string {
  const s = input.normalize("NFD");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (CONS[c]) {
      let base = CONS[c];
      if (s[i + 1] === "़") { base = NUKTA[c] ?? base; i++; }
      const n = s[i + 1];
      if (n === "्") { out += base; i++; }
      else if (MAT[n]) { out += base + MAT[n]; i++; }
      else out += base + (n && /[\u0900-\u097F]/.test(n) && !/[।॥०-९]/.test(n) ? "a" : "");
    } else if (VOW[c]) out += VOW[c];
    else if (c === "ं" || c === "ँ") out += "n";
    else if (c === "ः") out += "h";
    else if (c >= "०" && c <= "९") out += String(c.charCodeAt(0) - 0x966);
    else if (!/[\u0900-\u097F]/.test(c)) out += c;
  }
  return out;
}

export function slugify(input: string): string {
  return transliterate(input).normalize("NFKD").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "") || "khabar";
}


/* ---------- HTML ---------- */

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", ndash: "–", mdash: "—" };
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, h, d, n) => {
    if (n) return ENT[n.toLowerCase()] ?? m;
    const cp = h ? parseInt(h, 16) : Number(d);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
  });
}
export function plain(html: string): string {
  return decodeEntities(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|h[1-6]|li|blockquote|div|td|th|tr)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
    .replace(/[ \t\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The only HTML that can reach a reader's page passes through here. */
export function cleanHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["p", "h2", "h3", "ul", "ol", "li", "blockquote", "strong", "b", "em", "i", "u", "s", "a", "br", "hr", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "iframe"],
    allowedAttributes: { a: ["href", "rel", "target"], img: ["src", "alt", "title", "width", "height", "loading"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"], iframe: ["src", "title", "loading", "allowfullscreen"] },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { href: attribs.href ?? "", ...(/^https?:/.test(attribs.href ?? "") ? { rel: "noopener nofollow" } : {}) } }),
      img: (tagName, attribs) => ({ tagName, attribs: { ...attribs, loading: "lazy" } }),
    },
    // Photos come only from the media library, and frames only from YouTube's player without tracking cookies.
    exclusiveFilter: (f) => (f.tag === "img" && !/^\/media\/\d+$/.test(f.attribs.src ?? "")) || (f.tag === "iframe" && !/^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}$/.test(f.attribs.src ?? "")),
  });
}

export const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");
export const readMinutes = (html: string) => Math.max(1, Math.round(words(plain(html)).length / 200));
export function parseList(s: unknown): string[] {
  try { const v = JSON.parse(String(s ?? "[]")); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

/* ---------- Dates (always Indian time) ---------- */

const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("hi-IN-u-nu-latn", { timeZone: "Asia/Kolkata", ...o });
const fDate = f({ day: "numeric", month: "long", year: "numeric" });
const fTime = f({ hour: "numeric", minute: "2-digit", hour12: false });
const fFull = f({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const dateHi = (t: number) => fDate.format(t);
export const dateTimeHi = (t: number) => `${fDate.format(t)}, ${fTime.format(t)} बजे`;
export const todayHi = () => fFull.format(Date.now());
const fShort = f({ day: "numeric", month: "long" });
/** For lists in order of time: the clock today, the date before that. */
export const clockHi = (t: number) => (dayKey(t) === dayKey() ? fTime.format(t) : fShort.format(t));
export function agoHi(t: number, at = Date.now()): string {
  const m = Math.max(0, Math.round((at - t) / 60000));
  if (m < 1) return "अभी";
  if (m < 60) return `${m} मिनट पहले`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} घंटे पहले`;
  return dateHi(t);
}
export const dayKey = (t = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(t);

/* ---------- Checks on drafts ---------- */

export interface Similarity { overlapPct: number; longestRun: number; passage: string; outlet: string }

/** Gives the positions of the words that are not part of a name. */
function withoutNames(names: string[]) {
  const list = names.map(words).filter((n) => n.length).sort((a, b) => b.length - a.length);
  return (all: string[]) => {
    const at: number[] = [];
    for (let i = 0; i < all.length; ) { const n = list.find((n) => n.every((w, k) => all[i + k] === w)); if (n) i += n.length; else at.push(i++); }
    return at;
  };
}
/** Every stretch of a text that shares five or more words in a row with a source, and how many five-word sequences that makes. */
export function matches(text: string, sources: { text: string }[], names: string[] = []): { passages: string[]; hits: number } {
  const strip = withoutNames(names), N = 5, grams = new Set<string>(), full = words(text), at = strip(full), passages: string[] = [];
  for (const src of sources) { const all = words(src.text), s = strip(all).map((i) => all[i]); for (let i = 0; i + N <= s.length; i++) grams.add(s.slice(i, i + N).join(" ")); }
  let hits = 0, from = -1, to = -1;
  const close = () => { if (from >= 0) passages.push(full.slice(at[from], at[to] + 1).join(" ")); from = -1; };
  for (let i = 0; i + N <= at.length; i++) {
    if (!grams.has(at.slice(i, i + N).map((k) => full[k]).join(" "))) continue;
    hits++; if (from >= 0 && i > to + 1) close(); if (from < 0) from = i; to = i + N - 1;
  }
  close();
  return { passages, hits };
}
/**
 * How close a draft is to any one source: the share of the draft's five-word
 * sequences found in that source, and the longest run of identical words.
 * Names and official titles cannot be worded differently, so they do not count. The words around them still do.
 */
export function similarity(draft: string, sources: { outlet: string; text: string }[], names: string[] = []): Similarity {
  const strip = withoutNames(names);
  const full = words(draft), at = strip(full), d = at.map((i) => full[i]);
  let worst: Similarity = { overlapPct: 0, longestRun: 0, passage: "", outlet: "" };
  for (const src of sources) {
    const whole = words(src.text), s = strip(whole).map((i) => whole[i]);
    const N = 5;
    const grams = new Set<string>();
    for (let i = 0; i + N <= s.length; i++) grams.add(s.slice(i, i + N).join(" "));
    let hit = 0;
    for (let i = 0; i + N <= d.length; i++) if (grams.has(d.slice(i, i + N).join(" "))) hit++;
    const pct = d.length >= N ? (100 * hit) / (d.length - N + 1) : 0;
    // Longest common run of words, by dynamic programming over two rows.
    let best = 0, end = 0;
    let prev = new Uint16Array(s.length + 1);
    for (let i = 1; i <= d.length; i++) {
      const cur = new Uint16Array(s.length + 1);
      for (let j = 1; j <= s.length; j++) if (d[i - 1] === s[j - 1]) { cur[j] = prev[j - 1] + 1; if (cur[j] > best) { best = cur[j]; end = i; } }
      prev = cur;
    }
    if (pct > worst.overlapPct || best > worst.longestRun) {
      const longer = best > worst.longestRun;
      worst = {
        overlapPct: Math.max(worst.overlapPct, Math.round(pct * 10) / 10), longestRun: Math.max(worst.longestRun, best),
        passage: longer ? full.slice(at[end - best], at[end - 1] + 1).join(" ") : worst.passage, outlet: longer || !worst.outlet ? src.outlet : worst.outlet,
      };
    }
  }
  return worst;
}

/** Blanks out every five-word sequence of a text that also stands in one of the others. */
export function withoutShared(text: string, others: string[]): string {
  if (!others.length) return text;
  const N = 5, grams = new Set<string>(), w = words(text), shared = new Set<number>();
  for (const o of others) { const x = words(o); for (let i = 0; i + N <= x.length; i++) grams.add(x.slice(i, i + N).join(" ")); }
  for (let i = 0; i + N <= w.length; i++) if (grams.has(w.slice(i, i + N).join(" "))) for (let j = i; j < i + N; j++) shared.add(j);
  // A word that no article contains, so runs stop here.
  return w.map((x, i) => (shared.has(i) ? "zzshared" : x)).join(" ");
}

/** Numbers in the draft that no source contains. A cheap catch for invented figures. */
export function unsupportedNumbers(draft: string, sources: string[]): string[] {
  const have = new Set(sources.flatMap((s) => words(s).flatMap((w) => w.match(/\d+/g) ?? [])));
  const seen = new Set<string>();
  for (const w of words(draft)) for (const n of w.match(/\d+/g) ?? []) if (!have.has(n)) seen.add(n);
  return [...seen];
}
