import list from "./library.json" with { type: "json" };

/* Free photos of everyday subjects, for stories that have no picture of their own: about 5,400 photos from Google's Open Images set, all CC BY 2.0.
   About 3,800 come from India. The rest are objects that look the same anywhere. Each line holds: id, marks (v or t for the set it is in, i for India,
   f for a face), page on Flickr, author, title, and what people confirmed is in the picture. */
export interface LibraryPhoto { url: string; title: string; labels: string[]; author: string; source: string }

const LICENSE = "CC BY 2.0";
export const libraryCredit = (p: LibraryPhoto) => `${p.author}, ${LICENSE}`;
/** Words that say nothing about what is in a picture. */
const EMPTY = new Set("a an and at by for from in india indian near new of on or photo picture the to with".split(" "));
const stem = (w: string) => w.replace(/ies$/, "y").replace(/(ss|us|is)$/, "$1 ").replace(/s$/, "").trim();
const split = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem);

/** The photos that show a subject, given as English words such as "city bus". Every word must be in the title or the labels. */
export function searchLibrary(subject: string, skip: (source: string) => boolean = () => false, limit = 12): LibraryPhoto[] {
  const words = [...new Set(split(subject))].filter((w) => !EMPTY.has(w));
  if (!words.length) return [];
  const phrase = split(subject).join(" "), hits: { score: number; p: LibraryPhoto }[] = [];
  for (const row of list as string[]) {
    const low = row.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const [id, marks, path, author, title, tags] = row.split("\t"), labels = tags ? tags.split("|") : [];
    const named = labels.map((l) => split(l)), told = split(title), all = new Set([...named.flat(), ...told]);
    if (!words.every((w) => all.has(w))) continue;
    const source = `https://www.flickr.com/photos/${path}`;
    if (skip(source)) continue;
    const score = (named.some((l) => l.join(" ") === phrase) ? 3 : 0) + words.filter((w) => told.includes(w)).length * 2 / words.length + (marks.includes("i") ? 2 : 0) - (marks.includes("f") ? 2 : 0) - labels.length * 0.15;
    hits.push({ score, p: { url: `https://open-images-dataset.s3.amazonaws.com/${marks.includes("v") ? "validation" : marks.includes("t") ? "test" : "train"}/${id}.jpg`, title, labels, author, source } });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit).map((h) => h.p);
}
