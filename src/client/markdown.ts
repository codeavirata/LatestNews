import { Marked } from "marked";

/** A node as the editor stores it. */
export interface Doc { type: string; attrs?: Record<string, any>; content?: Doc[]; text?: string; marks?: { type: string; attrs?: Record<string, any> }[] }
export const EMBED = "https://www.youtube-nocookie.com/embed/", VIDEO_TITLE = "YouTube वीडियो";
/** The id of one YouTube video, from any form of its address. */
export function youtubeId(address: string): string | null {
  try {
    const u = new URL(address.trim()), host = u.hostname.replace(/^(www|m)\./, "");
    const id = host === "youtu.be" ? u.pathname.slice(1) : /^youtube(-nocookie)?\.com$/.test(host) ? u.searchParams.get("v") ?? u.pathname.split("/")[2] : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}

/* ---------- Markdown to HTML ---------- */
const marked = new Marked({ gfm: true });
marked.use({
  // Only links written as links become links, so a web address in the text stays as it was typed.
  tokenizer: { url() { return undefined; } },
  renderer: {
    // The headline is the page's first level, so the story uses the second and third.
    heading({ tokens, depth }) { const n = depth < 3 ? 2 : 3; return `<h${n}>${this.parser.parseInline(tokens)}</h${n}>\n`; },
    // A photo stands on its own in a story, not inside a paragraph.
    paragraph({ tokens }) { const html = this.parser.parseInline(tokens); return tokens.every((t) => t.type === "image" || !t.raw.trim()) ? html : `<p>${html}</p>\n`; },
  },
});
/** The result is only ever read by the editor, which keeps the kinds of content it knows and drops the rest. */
export const toHtml = (md: string): string => marked.parse(md.replace(/^[ \t]*(https:\/\/\S+)[ \t]*$/gm, (line, address) => {
  const id = youtubeId(address); return id ? `\n<iframe src="${EMBED}${id}" title="${VIDEO_TITLE}"></iframe>\n` : line;
}), { async: false });

/* ---------- Markdown from the editor's content ---------- */
const escape = (t: string) => t.replace(/[\\`*_[\]<>~|]/g, "\\$&").replace(/&(?=#?\w+;)/g, "&amp;");
/** Signs that would start a list, a heading or a quote when they open a line. */
const lineStart = (t: string) => t.replace(/^(\s*)([#+=-])/, "$1\\$2").replace(/^(\s*\d+)([.)])/, "$1\\$2");
const WRAP: Record<string, string> = { bold: "**", italic: "*", strike: "~~" };
const target = (href: string) => (/[\s()<>]/.test(href) ? `<${href}>` : href);

function inline(nodes: Doc[] = []): string {
  let out = "", open: { type: string; attrs?: Record<string, any> }[] = [];
  const same = (a: { type: string; attrs?: object }, b: { type: string; attrs?: object }) => a.type === b.type && JSON.stringify(a.attrs) === JSON.stringify(b.attrs);
  const close = (m: { type: string; attrs?: Record<string, any> }) => (m.type === "link" ? `](${target(m.attrs!.href)})` : WRAP[m.type] ?? "");
  // Marks hug the words: a space just inside them is moved out, because Markdown does not accept it there.
  const shut = (keep: number) => { while (open.length > keep) { const gap = /\s*$/.exec(out)![0]; out = out.slice(0, out.length - gap.length) + close(open.pop()!) + gap; } };
  for (const n of nodes) {
    const marks = [...(n.marks ?? [])].sort((a, b) => Number(b.type === "link") - Number(a.type === "link"));
    let keep = 0; while (keep < open.length && keep < marks.length && same(open[keep], marks[keep])) keep++;
    shut(keep);
    let text = n.type === "hardBreak" ? "\\\n" : escape(n.text ?? "");
    if (marks.length > keep) { const gap = /^\s*/.exec(text)![0]; out += gap; text = text.slice(gap.length); }
    for (const m of marks.slice(keep)) { out += m.type === "link" ? "[" : WRAP[m.type] ?? ""; open.push(m); }
    out += text;
  }
  shut(0); return out;
}
/** The same content with the spaces at the edge of bold, italic or a link moved outside it, which looks alike and is how Markdown writes it. */
export function tidy(n: Doc): Doc {
  if (!n.content) return n;
  const out: Doc[] = [], push = (x: Doc) => { const last = out.at(-1); if (x.type === "text" && last?.type === "text" && JSON.stringify(last.marks) === JSON.stringify(x.marks)) last.text! += x.text; else if (x.type !== "text" || x.text) out.push(x); };
  for (const k of n.content) {
    if (k.type !== "text" || !k.marks) { push(k.type === "text" ? { ...k } : tidy(k)); continue; }
    const [, a, mid, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(k.text!)!; push({ type: "text", text: a }); push({ ...k, text: mid }); push({ type: "text", text: z });
  }
  return { ...n, content: out };
}
const indent = (t: string, by: string) => t.split("\n").map((l, i) => (i && l ? by + l : l)).join("\n");

/** One block as Markdown, or null for a kind that Markdown has no sign for. */
export function block(n: Doc): string | null {
  const kids = n.content ?? [];
  if (n.type === "paragraph") return inline(kids).split("\n").map(lineStart).join("\n");
  if (n.type === "heading") return `${"#".repeat(n.attrs!.level)} ${inline(kids)}`;
  if (n.type === "horizontalRule") return "---";
  if (n.type === "image") return `![${escape(n.attrs!.alt ?? "")}](${target(n.attrs!.src)}${n.attrs!.title ? ` "${String(n.attrs!.title).replace(/"/g, "&quot;")}"` : ""})`;
  if (n.type === "video") return `https://www.youtube.com/watch?v=${String(n.attrs!.src).split("/").pop()}`;
  if (n.type === "table") {
    const rows = kids.map((r) => (r.content ?? []).map((c) => inline(c.content?.[0]?.content))); if (!rows[0]) return null;
    const line = (r: string[]) => `| ${r.join(" | ")} |`; return [line(rows[0]), line(rows[0].map(() => "---")), ...rows.slice(1).map(line)].join("\n");
  }
  const inner = kids.map((k) => (k.type === "listItem" ? (k.content ?? []).map(block) : [block(k)])); if (inner.some((x) => x.includes(null))) return null;
  if (n.type === "blockquote") return inner.map((x) => x[0]).join("\n\n").split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
  if (n.type === "bulletList") return inner.map((x) => `- ${indent(x.join("\n"), "  ")}`).join("\n");
  if (n.type === "orderedList") { const from = n.attrs?.start ?? 1; return inner.map((x, i) => { const no = `${from + i}. `; return no + indent(x.join("\n"), " ".repeat(no.length)); }).join("\n"); }
  return null;
}
