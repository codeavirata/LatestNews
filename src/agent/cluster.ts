import { all, now, run, type Row } from "../db.ts";
import { words } from "../lib/text.ts";
import { sameEvent } from "./write.ts";

const STOP = new Set(words(`का के की को से में पर है हैं था थी थे और या यह वह ये वो एक ने कि जो तो भी ही हो होगा होगी होंगे कर करें किया किए करने लिए साथ बाद पहले अब तक जब तब क्या क्यों कैसे कौन कहां
 इस उस इन उन इसके उसके अपने अपनी अपना कहा बताया बोले बड़ा बड़ी बड़े नई नए नया आज कल न्यूज़ ख़बर खबर ताजा live update news hindi लाइव अपडेट वीडियो video देखें जानें जानिए गया गई गए रहा रही रहे
 दिया दी दिए नहीं कोई कुछ सभी सब बीच द्वारा तहत वाले वाली वाला the of in to a and for on is at`));
const stem = (w: string) => (w.length > 3 ? w.replace(/(ियों|ियां|ाओं|ाएं|ों|ें|ीं|ो|े|ी|ा|ि)$/u, "") : w);
export const terms = (s: string) => words(s).filter((w) => w.length > 1 && !STOP.has(w)).map(stem).filter((w) => w.length > 1);

type Vec = Map<string, number>;
export function vectors(docs: { title: string; summary: string }[]): Vec[] {
  const tfs = docs.map((d) => {
    const m: Vec = new Map();
    for (const w of terms(d.title)) m.set(w, (m.get(w) ?? 0) + 2);
    for (const w of terms(d.summary.slice(0, 500))) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  });
  const df = new Map<string, number>();
  for (const m of tfs) for (const w of m.keys()) df.set(w, (df.get(w) ?? 0) + 1);
  for (const m of tfs) {
    let n = 0;
    for (const [w, c] of m) { const v = (1 + Math.log(c)) * Math.log(1 + docs.length / df.get(w)!); m.set(w, v); n += v * v; }
    n = Math.sqrt(n) || 1;
    for (const [w, v] of m) m.set(w, v / n);
  }
  return tfs;
}
export function cosine(a: Vec, b: Vec): number {
  if (a.size > b.size) [a, b] = [b, a];
  let s = 0;
  for (const [w, v] of a) s += v * (b.get(w) ?? 0);
  return s;
}

// Tuned on a day of real headlines: at 0.20 unrelated stories start to merge.
const JOIN = 0.25;

/** Assigns each new item to the story it belongs to, comparing with every item in the window. */
export async function clusterItems(windowMs: number): Promise<number> {
  const items = await all("select id,title,summary,outlet,cluster_id,published_at from items where published_at>? order by cluster_id is null, published_at", now() - windowMs * 1.5);
  const vecs = vectors(items as any);
  const groups = new Map<number, number[]>();
  items.forEach((it, i) => { if (it.cluster_id) groups.set(it.cluster_id, [...(groups.get(it.cluster_id) ?? []), i]); });
  const touched = new Set<number>();
  for (const [i, it] of items.entries()) {
    if (it.cluster_id) continue;
    let best = 0, id = 0;
    for (const [cid, members] of groups) {
      const sims = members.map((m) => cosine(vecs[i], vecs[m]));
      // Average over the group, so one loose link cannot chain two stories together.
      const score = (Math.max(...sims) + sims.reduce((a, b) => a + b, 0) / sims.length) / 2;
      if (score > best) { best = score; id = cid; }
    }
    if (best < JOIN) id = (await run("insert into clusters(title,created_at,updated_at) values(?,?,?)", it.title, now(), now())).id;
    groups.set(id, [...(groups.get(id) ?? []), i]);
    await run("update items set cluster_id=? where id=?", id, it.id);
    touched.add(id);
  }
  for (const id of touched) {
    // A story that had too few shared facts gets another chance once more reports arrive.
    await run("update clusters set outlets=(select count(distinct outlet) from items where cluster_id=?), updated_at=?, status=case status when 'thin' then 'new' else status end where id=?", id, now(), id);
  }
  return touched.size;
}
/** Joins stories that the AI finds to be one event. Returns how many went into another. */
export async function mergeStories(model: string, cap: number, windowMs: number): Promise<number> {
  const rows = await all("select id,title,outlets,article_id from clusters c where split=0 and status in ('new','thin','drafted') and exists(select 1 from items i where i.cluster_id=c.id and i.published_at>?) order by updated_at desc limit 300", now() - windowMs);
  if (rows.length < 2) return 0;
  let joined = 0;
  for (const g of await sameEvent(model, cap, rows as (Row & { title: string })[])) {
    // A story that already has a draft takes the others in, so one event is not written twice.
    const [into, ...rest] = g.sort((a, b) => Number(!!b.article_id) - Number(!!a.article_id) || b.outlets - a.outlets);
    for (const r of rest) {
      if (r.article_id) continue;
      await run("update items set cluster_id=? where cluster_id=?", into.id, r.id);
      await run("delete from clusters where id=?", r.id);
      joined++;
    }
    await run("update clusters set outlets=(select count(distinct outlet) from items where cluster_id=?), updated_at=?, status=case status when 'thin' then 'new' else status end where id=?", into.id, now(), into.id);
  }
  return joined;
}
/** A story's reports, government ones first. */
export const clusterItemsOf = (id: number): Promise<Row[]> => all("select i.*,f.official from items i join feeds f on f.id=i.feed_id where i.cluster_id=? order by f.official desc, i.published_at desc", id);
/** Moves reports that turned out to be about something else into stories of their own. */
export async function detach(items: Row[], from: number) {
  // Marked as split, so they are not put back together on the next run.
  for (const it of items) await run("update items set cluster_id=? where id=?", (await run("insert into clusters(title,split,created_at,updated_at) values(?,1,?,?)", it.title, now(), now())).id, it.id);
  await run("update clusters set outlets=(select count(distinct outlet) from items where cluster_id=?) where id=?", from, from);
}
