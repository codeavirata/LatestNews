import { words } from "../lib/words.ts";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import { DOMParser as Reader, DOMSerializer, type Node as Content } from "@tiptap/pm/model";
import { block, type Doc, EMBED, tidy, toHtml, VIDEO_TITLE, youtubeId } from "./markdown.ts";

/** A YouTube video, shown with YouTube's player that sets no cookies until it is played. */
const Video = Node.create({
  name: "video", group: "block", atom: true, draggable: true,
  addAttributes: () => ({ src: { default: "" }, title: { default: VIDEO_TITLE } }),
  parseHTML: () => [{ tag: "iframe[src]" }],
  renderHTML: ({ HTMLAttributes }) => ["iframe", { ...HTMLAttributes, loading: "lazy", allowfullscreen: "true" }],
  // A frame would swallow clicks, so while writing the video stands as its picture-sized card.
  addNodeView: () => ({ node }) => { const dom = document.createElement("div"); dom.className = "video"; dom.lang = "en"; dom.textContent = `YouTube video ${node.attrs.src.split("/").pop()}`; return { dom }; },
});

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const val = (s: string) => ($(s) as HTMLInputElement | null)?.value ?? "";
const dialog = (s: string) => $<HTMLDialogElement>(s);

/* ================= Image dialog (composer and media library) ================= */
let onImage: (m: { id: number; alt: string }) => void = () => {};
let bitmap: ImageBitmap | null = null;
type Edit = { turns: number; flip: boolean; ratio: string; pos: string; bright: string; contrast: string };
const fresh = (): Edit => ({ turns: 0, flip: false, ratio: "", pos: "50", bright: "100", contrast: "100" });
let edit = fresh(), past: Edit[] = [];

function drawImage() {
  if (!bitmap) return;
  const side = edit.turns % 2 === 1, W = side ? bitmap.height : bitmap.width, H = side ? bitmap.width : bitmap.height;
  let w = W, h = H;
  const r = Number(edit.ratio);
  if (r) { if (W / H > r) w = H * r; else h = W / r; }
  const p = Number(edit.pos) / 100, x = (W - w) * p, y = (H - h) * p, k = Math.min(1, 1600 / w);
  const cv = $<HTMLCanvasElement>("#img-canvas"), g = cv.getContext("2d")!;
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  g.filter = `brightness(${edit.bright}%) contrast(${edit.contrast}%)`;
  g.scale(k, k); g.translate(-x + W / 2, -y + H / 2);
  if (edit.flip) g.scale(-1, 1);
  g.rotate((edit.turns * Math.PI) / 2);
  g.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
}
function change(p: Partial<Edit>) { past.push(edit); edit = { ...edit, ...p }; syncImage(); }
function syncImage() {
  for (const [id, k] of [["#img-ratio", "ratio"], ["#img-pos", "pos"], ["#img-bright", "bright"], ["#img-contrast", "contrast"]] as const) ($(id) as HTMLInputElement).value = edit[k];
  drawImage();
}
function stage(editing: boolean) { $("#img-pick").hidden = editing; $("#img-edit").hidden = !editing; $("#img-err").textContent = ""; }
/** The article that is open, so that the library leaves out photos other articles use. */
let composing = 0;
async function openImages(done: typeof onImage) {
  onImage = done; stage(false); dialog("#d-image").showModal();
  const list: any[] = await fetch(`/workspace/media.json?for=${composing}`).then((r) => r.json()).catch(() => []);
  $("#img-lib").replaceChildren(...list.map((m) => {
    const b = document.createElement("button"); b.type = "button"; b.title = `${m.alt} (${m.credit})`;
    const i = new window.Image(); i.src = `/media/${m.id}`; i.alt = m.alt; i.loading = "lazy"; b.append(i);
    b.onclick = () => { dialog("#d-image").close(); onImage(m); };
    return b;
  }));
}
if ($("#d-image")) {
  $("#img-file").addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    try { bitmap = await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { alertLine("This file could not be opened as an image."); return; }
    edit = fresh(); past = []; stage(true); syncImage(); (e.target as HTMLInputElement).value = "";
  });
  document.querySelectorAll<HTMLElement>("[data-img]").forEach((b) => (b.onclick = () => {
    if (b.dataset.img === "undo") { const p = past.pop(); if (p) { edit = p; syncImage(); } }
    else if (b.dataset.img === "rotate") change({ turns: (edit.turns + 1) % 4 }); else change({ flip: !edit.flip });
  }));
  for (const [id, k] of [["#img-ratio", "ratio"], ["#img-pos", "pos"], ["#img-bright", "bright"], ["#img-contrast", "contrast"]] as const) {
    let start: Edit | null = null;
    $(id).addEventListener("input", () => { start ??= edit; edit = { ...edit, [k]: val(id) }; drawImage(); });
    $(id).addEventListener("change", () => { if (start) past.push(start); start = null; });
  }
  $("#img-back").onclick = () => stage(false);
  $("#img-save").onclick = async () => {
    const err = $("#img-err"), btn = $<HTMLButtonElement>("#img-save");
    if (!val("#img-alt").trim() || !val("#img-credit").trim()) return void (err.textContent = "Add a description and a credit.");
    if (!$<HTMLInputElement>("#img-rights").checked) return void (err.textContent = "Confirm that we may use this photo.");
    btn.disabled = true;
    const cv = $<HTMLCanvasElement>("#img-canvas"), blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/webp", 0.82));
    const d = new FormData();
    d.set("file", blob!, "photo.webp"); d.set("alt", val("#img-alt")); d.set("credit", val("#img-credit")); d.set("rights", "1"); d.set("width", String(cv.width)); d.set("height", String(cv.height));
    const r = await fetch("/workspace/media", { method: "POST", body: d }).then((x) => x.json()).catch(() => ({ error: "Upload failed. Check your connection and try again." }));
    btn.disabled = false;
    if (r.error) return void (err.textContent = r.error);
    for (const id of ["#img-alt", "#img-credit"]) ($(id) as HTMLInputElement).value = "";
    $<HTMLInputElement>("#img-rights").checked = false;
    dialog("#d-image").close(); onImage(r);
  };
  if ($("#upload")) $("#upload").onclick = () => openImages(() => location.reload());
}
const alertLine = (t: string) => { const s = $("#saved"); if (s) { s.textContent = t; s.classList.add("bad"); } };

/* ================= Composer ================= */
if ($("#composer")) start();
function start() {
  const st = JSON.parse($("#composer").dataset.state!) as { id: number; version: number; status: string; body: string; live: boolean; cover: number | null; close: boolean; doubts: number };
  composing = st.id;
  let dirty = false, edited = false, timer = 0, saving: Promise<boolean> | null = null, cover = st.cover;

  const menu = document.createElement("ul"); menu.className = "slash"; menu.hidden = true; menu.setAttribute("role", "listbox"); document.body.append(menu);
  const blocks: [string, string, () => void][] = [
    ["शीर्षक", "heading h2 shirshak", () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    ["छोटा शीर्षक", "subheading h3", () => editor.chain().focus().toggleHeading({ level: 3 }).run()],
    ["सूची", "list bullet suchi", () => editor.chain().focus().toggleBulletList().run()],
    ["क्रम वाली सूची", "numbered ordered list", () => editor.chain().focus().toggleOrderedList().run()],
    ["उद्धरण", "quote", () => editor.chain().focus().toggleBlockquote().run()],
    ["तस्वीर", "image photo tasveer", () => insertImage()],
    ["वीडियो", "video youtube", () => addVideo()],
    ["तालिका", "table talika", () => addTable()],
    ["यह भी पढ़ें", "also read related link", () => alsoRead()],
    ["रेखा", "divider line rekha", () => editor.chain().focus().setHorizontalRule().run()],
  ];
  let hits = blocks, at = 0;
  const query = () => { const { $from, empty } = editor.state.selection; const m = empty && $from.parent.type.name === "paragraph" ? /^\/(\S*)$/.exec($from.parent.textBetween(0, $from.parentOffset)) : null; return m ? m[1].toLowerCase() : null; };
  function choose(i: number) {
    const { $from } = editor.state.selection, insert = hits[i][2]; menu.hidden = true;
    editor.chain().focus().deleteRange({ from: $from.start(), to: $from.pos }).run(); insert();
  }
  function slash() {
    const q = query();
    hits = q === null ? [] : blocks.filter((b) => (b[0] + " " + b[1]).includes(q));
    menu.hidden = !hits.length; if (!hits.length) return;
    at = Math.min(at, hits.length - 1);
    menu.replaceChildren(...hits.map((b, i) => { const li = document.createElement("li"); li.textContent = b[0]; li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(i === at)); li.onmousedown = (e) => { e.preventDefault(); choose(i); }; return li; }));
    const r = editor.view.coordsAtPos(editor.state.selection.from); menu.style.left = `${r.left}px`; menu.style.top = `${r.bottom + 6 + scrollY}px`;
  }
  const editor = new Editor({
    element: $("#editor"), content: st.body,
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, codeBlock: false, code: false, link: { openOnClick: false } }), Image, Video, TableKit.configure({ table: { resizable: false } }), Placeholder.configure({ placeholder: "यहां लिखें। विकल्पों के लिए / दबाएं।" })],
    editorProps: {
      attributes: { "aria-label": "Article body", lang: "hi", role: "textbox", "aria-multiline": "true" },
      handleKeyDown: (_v, e) => {
        if (menu.hidden) return false;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; slash(); return true; }
        if (e.key === "Enter") { choose(at); return true; }
        if (e.key === "Escape") { menu.hidden = true; return true; }
        return false;
      },
    },
    onUpdate: () => { touch(); if (!plainView) slash(); else if (!fromText) area.value = asMarkdown(); }, onSelectionUpdate: () => { if (!plainView) slash(); }, onBlur: () => { menu.hidden = true; },
  });

  /* ---- Markdown view ---- */
  // The same article as text with signs. The editor's own content stays the one that is saved: it follows what is typed here.
  const area = $<HTMLTextAreaElement>("#markdown"); let plainView = false, fromText = false, behind = false, follow = 0;
  const read = (html: string): Content => Reader.fromSchema(editor.schema).parse(new DOMParser().parseFromString(html, "text/html").body);
  const isBlank = (n: Content) => n.type.name === "paragraph" && !n.content.size;
  const filled = (doc: Content) => { const out: Content[] = []; doc.forEach((n) => { if (!isBlank(n)) out.push(n); }); return out; };
  const shape = (nodes: Content[]) => JSON.stringify(nodes.map((n) => tidy(n.toJSON() as Doc))).replace(/\s+/g, " ");
  const asHtml = (n: Content) => { const d = document.createElement("div"); d.append(DOMSerializer.fromSchema(editor.schema).serializeNode(n)); return d.innerHTML; };
  /** Every block is read back at once. One that would come back different is written as HTML instead, so nothing is lost. */
  function asMarkdown(): string {
    const nodes = filled(editor.state.doc), out = nodes.map((n) => { const md = block(n.toJSON() as Doc); return md !== null && shape(filled(read(toHtml(md)))) === shape([n]) ? md : asHtml(n); });
    // Two lists in a row would run together, so a remark that readers never see keeps them apart.
    const md = out.map((t, i) => (i && /List$/.test(nodes[i].type.name) && nodes[i].type === nodes[i - 1].type ? `<!-- -->\n\n${t}` : t)).join("\n\n");
    return shape(filled(read(toHtml(md)))) === shape(nodes) ? md : nodes.map(asHtml).join("\n\n");
  }
  const fit = () => { area.style.height = "auto"; area.style.height = `${area.scrollHeight + 2}px`; };
  /** Brings the editor's content up to date with the text. */
  function catchUp() { clearTimeout(follow); if (!behind) return; behind = false; fromText = true; editor.commands.setContent(read(toHtml(area.value)).toJSON(), { emitUpdate: true }); fromText = false; }
  area.addEventListener("input", () => { behind = true; touch(); fit(); clearTimeout(follow); follow = window.setTimeout(catchUp, 400); });
  function view(markdown: boolean, remember = true) {
    if (markdown === plainView) return;
    if (markdown) area.value = asMarkdown(); else catchUp();
    plainView = markdown; menu.hidden = true; $("#editor").hidden = markdown; $("#md").hidden = !markdown; $(".linkbox")?.remove();
    $("#as-markdown").setAttribute("aria-pressed", String(markdown)); if (markdown) fit(); tools();
    if (remember) { try { localStorage.setItem("write", markdown ? "markdown" : "normal"); } catch { /* The choice is then not remembered. */ } focusBody(); }
  }
  const focusBody = (at: "start" | "end" | null = null) => { if (!plainView) { editor.commands.focus(at); return editor.view.focus(); } area.focus({ preventScroll: at === null }); if (at) area.setSelectionRange(...(at === "start" ? [0, 0] : [area.value.length, area.value.length]) as [number, number]); };
  /** Writes at the cursor in a way that Undo can take back. */
  const put = (t: string) => { area.focus(); if (!document.execCommand("insertText", false, t)) { area.setRangeText(t, area.selectionStart, area.selectionEnd, "end"); area.dispatchEvent(new Event("input")); } };
  const around = (sign: string, end = sign, hint = "") => { const a = area.selectionStart, t = area.value.slice(a, area.selectionEnd) || hint; put(sign + t + end); area.setSelectionRange(a + sign.length, a + sign.length + t.length); };
  /** Puts a sign before each chosen line, or takes it away when all have it. */
  const before = (sign: string) => {
    const from = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1, stop = area.value.indexOf("\n", area.selectionEnd), lines = area.value.slice(from, stop < 0 ? undefined : stop).split("\n"), has = lines.every((l) => l.startsWith(sign));
    area.setSelectionRange(from, stop < 0 ? area.value.length : stop); put(lines.map((l) => (has ? l.slice(sign.length) : sign + l.replace(/^(#+|[->]) /, ""))).join("\n"));
  };
  const own = (t: string) => { const a = area.value.slice(0, area.selectionStart), b = area.value.slice(area.selectionEnd); put(`${!a || a.endsWith("\n\n") ? "" : a.endsWith("\n") ? "\n" : "\n\n"}${t}${b.startsWith("\n\n") ? "" : b.startsWith("\n") ? "\n" : "\n\n"}`); };
  /** Adds a block: in the normal view as it is, in the Markdown view as its text. */
  const add = (json: Doc) => { if (plainView) own(block(json)!); else editor.chain().focus().insertContent(json).run(); };
  const insertImage = () => openImages((m) => plainView ? add({ type: "image", attrs: { src: `/media/${m.id}`, alt: m.alt } }) : void editor.chain().focus().setImage({ src: `/media/${m.id}`, alt: m.alt }).run());
  const addTable = () => plainView ? own("| शीर्षक | शीर्षक |\n| --- | --- |\n| | |\n| | |") : !editor.isActive("table") && editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  /** One line under the toolbar that asks for an address. Pressing its button in the toolbar again puts it away. */
  function ask(id: string, hint: string, label: string, done: (v: string) => string | void) {
    const open = $(".linkbox"), same = open?.dataset.for === id; open?.remove(); if (same) return;
    const f = document.createElement("form"); f.className = "linkbox"; f.dataset.for = id; f.lang = "en";
    const i = document.createElement("input"), b = document.createElement("button"); i.type = "url"; i.required = true; i.placeholder = hint; i.setAttribute("aria-label", label); b.textContent = label; f.append(i, b);
    f.onsubmit = (e) => { e.preventDefault(); const wrong = done(i.value); if (wrong) { i.setCustomValidity(wrong); i.reportValidity(); } else f.remove(); };
    i.oninput = () => i.setCustomValidity("");
    $(".tools").after(f); i.focus();
  }
  const addVideo = () => ask("video", "https://www.youtube.com/watch?v=", "Add video", (v) => {
    const id = youtubeId(v); if (!id) return "Paste the address of one YouTube video.";
    add({ type: "video", attrs: { src: EMBED + id } });
  });
  let looking = 0;
  async function find() {
    const mine = ++looking, list: any[] = await fetch(`/workspace/find.json?q=${encodeURIComponent(val("#find-q"))}`).then((r) => r.json()).catch(() => []);
    if (mine !== looking) return;
    const others = list.filter((a) => a.slug !== (val("#slug") || ($("#slug") as HTMLInputElement).placeholder));
    $("#find-list").replaceChildren(...others.map((a) => {
      const li = document.createElement("li"), b = document.createElement("button"); b.type = "button"; b.className = "quiet"; b.textContent = a.title;
      b.onclick = () => { dialog("#d-find").close(); add({ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: "यह भी पढ़ें: " }, { type: "text", marks: [{ type: "link", attrs: { href: `/news/${a.slug}` } }], text: a.title }] }); };
      li.append(b); return li;
    }));
    if (!others.length) $("#find-list").textContent = "कोई प्रकाशित ख़बर नहीं मिली।";
  }
  const alsoRead = () => { ($("#find-q") as HTMLInputElement).value = ""; dialog("#d-find").showModal(); void find(); };
  let wait = 0; $("#find-q").addEventListener("input", () => { clearTimeout(wait); wait = window.setTimeout(find, 250); });
  const inTable: Record<string, () => void> = {
    "row+": () => editor.chain().focus().addRowAfter().run(), "col+": () => editor.chain().focus().addColumnAfter().run(), "row-": () => editor.chain().focus().deleteRow().run(), "col-": () => editor.chain().focus().deleteColumn().run(), "table-": () => editor.chain().focus().deleteTable().run(),
  };
  document.querySelectorAll<HTMLElement>("[data-table]").forEach((b) => (b.onclick = () => { editor.view.focus(); inTable[b.dataset.table!](); }));
  const cmds: Record<string, () => void> = {
    undo: () => editor.chain().focus().undo().run(), redo: () => editor.chain().focus().redo().run(), bold: () => editor.chain().focus().toggleBold().run(), italic: () => editor.chain().focus().toggleItalic().run(),
    h2: blocks[0][2], h3: blocks[1][2], ul: blocks[2][2], quote: blocks[4][2], image: insertImage, video: addVideo, table: addTable, also: alsoRead,
    link: () => {
      if (editor.isActive("link")) return void editor.chain().focus().extendMarkRange("link").unsetLink().run();
      ask("link", "https://", "Add link", (href) => void editor.chain().focus().setLink({ href }).run());
    },
  };
  document.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) => (b.onclick = () => { if (plainView) return signs[b.dataset.cmd!](); editor.view.focus(); cmds[b.dataset.cmd!](); }));
  const signs: Record<string, () => void> = {
    undo: () => { area.focus(); document.execCommand("undo"); }, redo: () => { area.focus(); document.execCommand("redo"); }, bold: () => around("**"), italic: () => around("*"),
    h2: () => before("## "), h3: () => before("### "), ul: () => before("- "), quote: () => before("> "), image: insertImage, video: addVideo, table: addTable, also: alsoRead, link: () => ask("link", "https://", "Add link", (href) => around("[", `](${href})`, "यहां पढ़ें")),
  };
  const marks: Record<string, [string, object?]> = { bold: ["bold"], italic: ["italic"], h2: ["heading", { level: 2 }], h3: ["heading", { level: 3 }], ul: ["bulletList"], quote: ["blockquote"], link: ["link"] };
  const tools = () => { for (const [k, m] of Object.entries(marks)) $(`[data-cmd=${k}]`).setAttribute("aria-pressed", String(!plainView && editor.isActive(m[0], m[1]))); $("#table-tools").hidden = plainView || !editor.isActive("table"); };
  // Every change counts, also one that leaves the cursor where it was, such as turning a line into a heading.
  editor.on("transaction", tools);

  /* ---- saving ---- */
  const say = (t: string, bad = false) => { const s = $("#saved"); s.textContent = t; s.classList.toggle("bad", bad); const p = $("#p-err"); if (p) p.textContent = bad ? t : ""; };
  const data = () => (catchUp(), {
    version: st.version, title: val("#title"), dek: val("#dek"), body: editor.getHTML(), category: val("#category"), series_id: val("#series"), author_id: val("#author"), cover_id: cover,
    tags: val("#tags").split(/[,،]/), key_points: val("#points").split("\n"), seo_title: val("#seo-title"), seo_description: val("#seo-desc"), slug: val("#slug"),
    featured: ($("#featured") as HTMLInputElement | null)?.checked, no_ads: ($("#no-ads") as HTMLInputElement | null)?.checked,
  });
  async function save(live = false): Promise<boolean> {
    if (saving) await saving;
    if (!dirty && !live) return true;
    if (st.live && !live) return false;
    clearTimeout(timer); dirty = false; say("Saving");
    saving = (async () => {
      const r = await fetch(`/workspace/api/${st.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...data(), live }) }).catch(() => null);
      const j = await r?.json().catch(() => null);
      if (!r?.ok) { dirty = true; say(j?.error ?? "Not saved. Check your connection. Your text is still here.", true); return false; }
      st.version = j.version; ($("#slug") as HTMLInputElement).placeholder = j.slug; seo(); if (!dirty) say(live ? "Live article updated" : "Saved"); return true;
    })();
    const ok = await saving; saving = null; return ok;
  }
  function touch() { dirty = edited = true; seo(); if (st.live) return say("Changes are not live yet"); say("Not saved yet"); clearTimeout(timer); timer = window.setTimeout(() => save(), 2000); }
  addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });
  addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(st.live); } if (e.key === "Escape" && document.body.classList.contains("focus")) document.body.classList.remove("focus"); });
  document.querySelectorAll("#composer input,#composer textarea,#composer select").forEach((el) => { if (!["markdown", "keyword", "correction", "new-note", "tips-on", "anyway-ok"].includes(el.id)) el.addEventListener("input", touch); });
  $("#keyword").addEventListener("input", seo);
  async function act(name: string, body: object = {}) {
    if (!st.live && !(await save())) return;
    const r = await fetch(`/workspace/api/${st.id}/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: st.version, ...body }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) {
      const box = $("#reword-box"); if (/too close/.test(j?.error ?? "") && name === "publish" && (edited || !$("#close-list")) && $("#recheck")) { say(j.error, true); return void $("#recheck").click(); }
      if (box && /too close/.test(j?.error ?? "")) { st.close = true; edited = false; seo(); box.hidden = false; dialog("#d-publish")?.close(); box.closest("details")!.open = true; box.scrollIntoView({ block: "center" }); }
      return say(j?.error ?? "That did not work. Try again.", true);
    }
    dirty = false; location.href = j.go;
  }
  const on = (id: string, f: () => void) => { const e = $(id); if (e) e.onclick = f; };
  // Steps that remove something ask for a second press on the same button.
  const twice = (id: string, name: string) => { let armed = false; on(id, () => { if (armed) return void act(name); armed = true; $(id).textContent = "Press again to confirm"; setTimeout(() => { armed = false; $(id).textContent = name === "delete" ? "Delete article" : "Unpublish"; }, 4000); }); };
  /** Selects a marked passage, wherever it stands: in the story, the headline, the summary or the key points. */
  const show = (passage: string): boolean => {
    const want = words(passage), find = (text: string): [number, number] | null => {
      const got = [...text.matchAll(/[\p{L}\p{M}\p{N}\u200c\u200d]+(?:,(?=\d)\d+)*/gu)], w = got.map((m) => words(m[0]).join(""));
      for (let i = 0; i + want.length <= w.length; i++) if (want.every((x, k) => w[i + k] === x)) return [got[i].index!, got[i + want.length - 1].index! + got[i + want.length - 1][0].length];
      return null;
    };
    for (const id of ["#title", "#dek", "#points", ...(plainView ? ["#markdown"] : [])]) { const el = $(id) as HTMLTextAreaElement, at = find(el.value); if (at) { el.focus(); el.setSelectionRange(...at); el.scrollIntoView({ block: "center" }); return true; } }
    for (const block of $("#editor").querySelectorAll<HTMLElement>("p,h2,h3")) {
      const at = find(block.textContent ?? ""); if (!at) continue;
      const range = document.createRange(), walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT); let pos = 0, begun = false;
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const end = pos + n.textContent!.length; if (!begun && at[0] < end) { range.setStart(n, at[0] - pos); begun = true; } if (begun && at[1] <= end) { range.setEnd(n, at[1] - pos); break; } pos = end; }
      block.closest<HTMLElement>("[contenteditable]")?.focus(); getSelection()!.removeAllRanges(); getSelection()!.addRange(range); block.scrollIntoView({ block: "center" }); return true;
    }
    return false;
  };
  document.querySelectorAll<HTMLButtonElement>("[data-find]").forEach((b) => (b.onclick = () => { if (!show(b.dataset.find!)) b.textContent = "Runs across two parts, or already changed"; }));
  const listed = st.version, agreed = $("#anyway-ok") as HTMLInputElement | null;
  if (agreed) agreed.onchange = () => { ($("#publish-anyway") as HTMLButtonElement).disabled = !agreed.checked; };
  on("#publish-anyway", () => void act("publish", { anyway: true, seen: listed }));
  on("#reword", async () => { const b = $("#reword") as HTMLButtonElement; b.disabled = true; b.textContent = "Rewording";
    const stop = (why: string) => { say(why, true); b.disabled = false; b.textContent = "Reword close passages"; };
    if (!(await save())) return stop("Not saved. Check your connection and try again.");
    let r = await send("reword", { version: st.version }); if (r.error) return stop(r.error);
    say("The AI is rewording. Please do not edit until it is done."); let lost = 0;
    for (;;) { await new Promise((f) => setTimeout(f, 4000)); r = await send("reworded", {}); if (r.go) { dirty = false; location.href = r.go; return; } if (r.error && ++lost > 5) return stop(r.error); }
  });
  on("#publish", () => {
    seo(); $("#p-title").textContent = val("#title") || "(शीर्षक नहीं है)"; const s = $("#category") as HTMLSelectElement; $("#p-cat").textContent = s.selectedOptions[0]?.text ?? "";
    $("#p-cover").replaceChildren(...[...$("#cover").children].map((x) => x.cloneNode())); $("#p-err").textContent = ""; dialog("#d-publish").showModal();
  });
  on("#publish-now", () => act("publish")); on("#submit", () => act("submit")); on("#changes", () => act("changes", { note: val("#note") }));
  on("#schedule", () => act("schedule", { at: new Date(val("#at")).getTime() })); on("#add-correction", () => act("correction", { note: val("#correction") }));
  on("#update-live", () => save(true)); on("#recheck", async () => { dirty = true; if (await save()) location.reload(); });
  on("#copy", () => act("copy"));
  /** For steps that answer in place and do not leave the page. */
  const send = async (name: string, data: object): Promise<any> => {
    const r = await fetch(`/workspace/api/${st.id}/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) }).catch(() => null);
    return (await r?.json().catch(() => null)) ?? { error: "That did not work. Check your connection and try again." };
  };
  async function addNote(note: string): Promise<boolean> {
    const r = await send("note", { note }); if (r.error) { say(r.error, true); return false; }
    const li = document.createElement("li"), b = document.createElement("b"), t = document.createElement("span"), p = document.createElement("p");
    b.textContent = r.name; t.className = "soft"; t.textContent = ` ${r.at}`; p.lang = "hi"; p.textContent = r.body; li.append(b, t, p); $("#notes").append(li); return true;
  }
  on("#add-note", async () => { const box = $("#new-note") as HTMLTextAreaElement; if (await addNote(box.value)) box.value = ""; });
  async function here() {
    if (document.visibilityState !== "visible") return;
    const { others = [] } = await send("here", {}), line = $("#others");
    line.hidden = !others.length; line.textContent = others.length ? `${others.join(", ")} ${others.length === 1 ? "has" : "have"} this article open too. Agree on who edits, because the first save wins.` : "";
  }
  void here(); setInterval(here, 60e3);

  /* ---- AI suggestions ---- */
  const LABELS: Record<string, string> = { headlines: "Headline", seo_title: "Search title", seo_description: "Search description", slug: "Address", tags: "Tags", dek: "Summary line", key_points: "Key points" };
  const FIELDS: Record<string, string> = { headlines: "#title", seo_title: "#seo-title", seo_description: "#seo-desc", slug: "#slug", tags: "#tags", dek: "#dek", key_points: "#points" };
  const fill = (key: string, v: string) => { const el = $(FIELDS[key]) as HTMLInputElement; el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
  document.querySelectorAll<HTMLButtonElement>("[data-headline]").forEach((b) => (b.onclick = () => { fill("headlines", b.dataset.headline!); b.textContent = "Used"; }));
  document.querySelectorAll<HTMLButtonElement>("[data-assist]").forEach((b) => (b.onclick = async () => {
    const all = document.querySelectorAll<HTMLButtonElement>("[data-assist]"), box = $("#assist"); all.forEach((x) => (x.disabled = true)); box.textContent = "Thinking";
    catchUp(); const r = await send("assist", { kind: b.dataset.assist, title: val("#title"), dek: val("#dek"), body: editor.getHTML() }); all.forEach((x) => (x.disabled = false));
    if (r.error) { box.textContent = r.error; return; }
    const rows = Object.entries<string | string[]>(r).filter(([k]) => !($(FIELDS[k]) as HTMLInputElement).disabled).flatMap(([k, v]) => (k === "headlines" ? (v as string[]).map((x) => [k, x]) : [[k, k === "tags" ? (v as string[]).join(", ") : Array.isArray(v) ? v.join("\n") : v]])).filter(([, v]) => v);
    box.replaceChildren(...rows.map(([k, v]) => {
      const d = document.createElement("div"), l = document.createElement("span"), t = document.createElement("p"), use = document.createElement("button"); d.className = "idea"; l.className = "soft"; l.textContent = LABELS[k]; t.textContent = v; t.lang = k === "slug" ? "en" : "hi"; use.type = "button"; use.className = "quiet"; use.textContent = "Use this";
      use.onclick = () => { fill(k, v); use.textContent = "Used"; }; d.append(l, t, use); return d;
    }));
    if (!rows.length) box.textContent = "No suggestions came back. Try again.";
  }));

  /* ---- suggestions that come by themselves ---- */
  // After a pause in typing the whole article goes out once, and what comes back waits in the list. Nothing is written until a button is pressed.
  const PAUSE = 6000, GAP = 60e3, ENOUGH = 200, FEW = 3;
  type Advice = { fixes: { find: string; replace: string; why: string }[]; review: string[]; notes: string[]; key_points: string[]; tags: string[] } & Record<"title" | "dek" | "section" | "photo" | "seo_title" | "seo_description" | "slug", string>;
  type Tip = { id: string; label: string; text: string; was?: string; why?: string; act?: string; lang?: string; fills?: () => boolean; use?: () => void | boolean | "stay" | Promise<void | boolean | "stay"> };
  const letters = () => editor.getText().trim().length, gone = new Set<string>(), empty = (id: string) => !val(id).trim() && !($(id) as HTMLInputElement).disabled;
  let tips: Tip[] = [], pause = 0, last = 0, seen = st.body.length ? letters() : 0, typed = 0, reading = false, resting = false, wide = false;
  const tipLine = (t: string, bad = false) => { const l = $("#tips-line"); l.textContent = t; l.hidden = !t; l.classList.toggle("bad", bad); };
  /** Swaps one passage of the story, and keeps its bold or link. False when the writer has changed it since. */
  function swap(find: string, replace: string): boolean {
    let at: [number, number] | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (at || !node.isTextblock) return !at;
      const i = node.textBetween(0, node.content.size, "\n", "\n").indexOf(find); if (i >= 0) at = [pos + 1 + i, pos + 1 + i + find.length]; return false;
    });
    if (!at) return false;
    // Only the letters that differ are replaced, so bold words and links around them stay.
    const most = Math.min(find.length, replace.length); let a = 0, z = 0;
    while (a < most && find[a] === replace[a]) a++;
    while (z < most - a && find.at(-1 - z) === replace.at(-1 - z)) z++;
    editor.view.dispatch(editor.state.tr.insertText(replace.slice(a, replace.length - z), at[0] + a, at[1] - z).scrollIntoView()); return true;
  }
  function drawTips() {
    const box = $("#tips"), n = tips.length; $("#tips-n").textContent = n ? `${n} new` : "";
    box.replaceChildren(...(wide ? tips : tips.slice(0, FEW)).map((t) => {
      const d = document.createElement("div"), l = document.createElement("span"), p = document.createElement("p"), acts = document.createElement("div"); d.className = "tip"; l.className = "soft"; l.textContent = t.label; p.textContent = t.text; p.lang = t.lang ?? "hi"; acts.className = "acts"; d.append(l);
      if (t.was) { const w = document.createElement("p"), x = document.createElement("s"); w.lang = "hi"; x.textContent = t.was; w.append(x); d.append(w); }
      d.append(p); if (t.why) { const w = document.createElement("p"); w.className = "soft"; w.textContent = t.why; d.append(w); }
      const drop = () => { gone.add(t.id); tips = tips.filter((x) => x !== t); drawTips(); if (!tips.length) tipLine("All done. New suggestions come when you write more."); };
      const button = (name: string, f: () => void) => { const b = document.createElement("button"); b.type = "button"; b.className = "quiet"; b.textContent = name; b.setAttribute("aria-label", `${name}: ${t.label}`); b.onclick = f; acts.append(b); };
      if (t.use) button(t.act ?? "Use this", async () => { const how = await t.use!(); if (how === "stay") return; if (how === false) { acts.replaceChildren("You have already changed this."); setTimeout(drop, 2500); } else drop(); });
      button(t.use ? "Ignore" : "Done", drop); d.append(acts); return d;
    }));
    if (!wide && n > FEW) { const b = document.createElement("button"); b.type = "button"; b.className = "quiet rest"; b.textContent = `Show ${n - FEW} more`; b.onclick = () => { wide = true; drawTips(); }; box.append(b); }
    $("#tips-all").hidden = tips.filter((t) => t.fills?.()).length < 2;
  }
  function toTips(r: Advice): Tip[] {
    const out: Tip[] = [], field = (key: string, id: string, label: string, v: string) => { if (v && empty(id)) out.push({ id: `${key}:${v}`, label, text: v, fills: () => empty(id), use: () => fill(key, v) }); };
    for (const f of r.fixes) out.push({ id: `fix:${f.find}`, label: "Better wording", was: f.find, text: f.replace, why: f.why, use: () => swap(f.find, f.replace) });
    for (const t of r.review) out.push({ id: `review:${t}`, label: "Check before you publish", text: t, lang: "en" });
    if (r.title) out.push({ id: `title:${r.title}`, label: "Headline", text: r.title, fills: () => empty("#title"), use: () => fill("headlines", r.title) });
    field("dek", "#dek", "Summary line", r.dek); field("key_points", "#points", "Key points", r.key_points.join("\n")); field("tags", "#tags", "Tags", r.tags.join(", "));
    const google = ([["seo_title", "#seo-title", r.seo_title], ["seo_description", "#seo-desc", r.seo_description], ["slug", "#slug", r.slug]] as const).filter(([, id, v]) => v && empty(id));
    if (google.length) out.push({ id: `google:${google.map((x) => x[2]).join()}`, label: "How it looks on Google", text: google.map((x) => x[2]).join("\n"), fills: () => google.some(([, id]) => empty(id)), use: () => google.forEach(([k, id, v]) => { if (empty(id)) fill(k, v); }) });
    const cat = $("#category") as HTMLSelectElement, name = [...cat.options].find((o) => o.value === r.section)?.text;
    if (name && cat.value !== r.section) out.push({ id: `section:${r.section}`, label: "Section", text: name, act: "Move it there", use: () => { cat.value = r.section; cat.dispatchEvent(new Event("input", { bubbles: true })); } });
    if (r.photo && !cover) out.push({ id: "photo", label: "Cover photo idea", text: r.photo, act: "Choose a photo", use: () => $("#pick-cover").click() });
    for (const t of r.notes) out.push({ id: `note:${t}`, label: "Note for the team", text: t, act: "Add to team notes", use: async () => (await addNote(t)) || "stay" });
    return out.filter((t) => !gone.has(t.id));
  }
  async function look(byItself: boolean) {
    if (reading) return; clearTimeout(pause);
    if (letters() < ENOUGH) return tipLine("Write a little more first, at least 200 letters.");
    reading = true; ($("#tips-now") as HTMLButtonElement).disabled = true; tipLine("Reading your article"); last = Date.now(); seen = letters(); typed = 0;
    const want = [["dek", "#dek"], ["key_points", "#points"], ["tags", "#tags"]].filter(([, id]) => empty(id)).map(([k]) => k);
    if (["#seo-title", "#seo-desc", "#slug"].some(empty)) want.push("google"); if (!cover) want.push("photo");
    catchUp(); const r = await send("assist", { kind: "all", auto: byItself, want, title: val("#title"), dek: val("#dek"), section: val("#category"), body: editor.getHTML() });
    reading = false; ($("#tips-now") as HTMLButtonElement).disabled = false;
    if (r.error) { resting = !!r.rest; return tipLine(r.error, !byItself && !r.rest); }
    resting = false; wide = false; tips = toTips(r); drawTips(); tipLine(tips.length ? "" : "Looks good. Nothing to suggest right now.");
    if (typed) plan();
  }
  /** Waits for a pause, for enough new text, and for a minute since the last look. */
  function plan() {
    clearTimeout(pause); if (!$("#tips-on") || !($("#tips-on") as HTMLInputElement).checked || resting || reading) return;
    if (letters() < ENOUGH || (last && typed < 40 && Math.abs(letters() - seen) < 120)) return;
    pause = window.setTimeout(() => { if (document.visibilityState === "visible") void look(true); }, Math.max(PAUSE, last + GAP - Date.now()));
  }
  if ($("#tips")) {
    const box = $("#tips-on") as HTMLInputElement, idle = () => tipLine(box.checked ? "Write a few lines and pause. Suggestions appear here by themselves." : "Press Look now when you want suggestions.");
    try { box.checked = localStorage.getItem("suggest") !== "off"; } catch { /* The choice is then not remembered. */ }
    box.addEventListener("change", (e) => { e.stopPropagation(); try { localStorage.setItem("suggest", box.checked ? "on" : "off"); } catch { /* As above. */ } if (!tips.length) idle(); plan(); });
    on("#tips-now", () => void look(false));
    on("#tips-all", () => { for (const t of tips.filter((x) => x.fills?.())) { void t.use!(); gone.add(t.id); tips = tips.filter((x) => x !== t); } drawTips(); if (!tips.length) tipLine("All done. New suggestions come when you write more."); });
    editor.on("update", () => { typed++; plan(); }); idle();
  }
  twice("#unpublish", "unpublish"); twice("#delete", "delete");
  on("#focus", () => document.body.classList.toggle("focus"));
  const preview = async () => { if (!st.live) await save(); $<HTMLIFrameElement>("#d-preview iframe").src = `/workspace/preview/${st.id}?t=${Date.now()}`; dialog("#d-preview").showModal(); };
  on("#preview", preview); on("#preview-2", preview);
  on("#history", async () => {
    if (!st.live) await save();
    dialog("#d-history").showModal();
    const list: any[] = await fetch(`/workspace/api/${st.id}/versions`).then((r) => r.json());
    $("#versions").replaceChildren(...list.map((v) => {
      const li = document.createElement("li"), b = document.createElement("button"); b.className = "quiet"; b.type = "button"; b.textContent = `${v.at}, ${v.by}: ${v.label}`;
      b.onclick = () => {
        const box = $("#v-body"), h = document.createElement("h2"), go = document.createElement("button"), txt = document.createElement("div");
        h.textContent = v.title || "(No headline)"; go.textContent = "Restore this version"; go.onclick = () => act("restore", { id: v.id });
        txt.innerHTML = v.body; // Stored bodies have already passed the server's HTML filter.
        box.replaceChildren(h, ...(st.live ? [] : [go]), txt);
      };
      li.append(b); return li;
    }));
  });
  const showCover = (id: number | null) => { cover = id; $("#cover").innerHTML = id ? `<img src="/media/${id}" alt="">` : ""; $("#drop-cover").hidden = !id; $("#pick-cover").textContent = id ? "Change photo" : "Add a photo"; touch(); };
  on("#pick-cover", () => openImages((m) => showCover(m.id))); on("#drop-cover", () => showCover(null));

  /* ---- what is left to do ---- */
  /** Opens the folded part a field stands in, then goes to the field. */
  const goTo = (id: string) => { dialog("#d-publish")?.close(); const el = $(id), d = el.closest("details"); if (d) d.open = true; if (el.tagName === "BUTTON") return el.click(); el.scrollIntoView({ block: "center" }); el.focus(); };
  function ready(chars: number) {
    // Each step: is it done, what it says when done and when not, where to do it, and whether publishing waits for it.
    const steps: [boolean, string, string, () => void, boolean][] = [
      [!!val("#title").trim(), "Headline", "Write a headline", () => goTo("#title"), true],
      [!!val("#dek").trim(), "Summary line", "Write a summary line", () => goTo("#dek"), false],
      [chars >= 200, "Story", "Write the story, at least 200 letters", () => { dialog("#d-publish")?.close(); focusBody("end"); }, true],
      [!!cover, "Cover photo", "Add a cover photo", () => goTo("#pick-cover"), false],
    ];
    const checks = $("#recheck")?.closest("details");
    const open = () => { dialog("#d-publish")?.close(); if (checks) { checks.open = true; checks.scrollIntoView({ block: "nearest" }); } };
    // Once the text changes the old answer no longer holds, and the server checks again when it is published.
    if (st.close && edited) steps.push([false, "", "Check the new wording against the sources", () => $("#recheck")?.click(), false]);
    else if (st.close) steps.push([false, "", "Reword passages too close to a source", open, true]);
    if (st.doubts) steps.push([false, "", st.doubts === 1 ? "Check one point the AI is unsure of" : `Check ${st.doubts} points the AI is unsure of`, open, false]);
    const must = steps.filter((x) => !x[0] && x[4]).length, rest = steps.filter((x) => !x[0]).length;
    $("#ready-line").textContent = must ? "Before you publish" : rest ? "Ready, but could be better" : "Ready to publish";
    document.querySelectorAll("[data-ready]").forEach((ul) => ul.replaceChildren(...steps.map(([ok, done, todo, go, needed]) => {
      const li = document.createElement("li"); li.className = ok ? "ok" : needed ? "must" : "could";
      if (ok) { li.textContent = done; const h = document.createElement("span"); h.className = "hide"; h.textContent = ", done"; li.append(h); return li; }
      const b = document.createElement("button"); b.type = "button"; b.textContent = todo; b.onclick = go; li.append(b); if (needed) { const n = document.createElement("span"); n.className = "soft"; n.textContent = "Needed"; li.append(n); } return li;
    })));
    const now = $("#publish-now") as HTMLButtonElement | null, later = $("#schedule") as HTMLButtonElement | null; if (now) now.disabled = !!must; if (later) later.disabled = !!must;
  }

  /* ---- SEO ---- */
  function seo() {
    const slug = val("#slug") || ($("#slug") as HTMLInputElement).placeholder;
    const title = val("#seo-title") || val("#title"), desc = val("#seo-desc") || val("#dek"), kw = val("#keyword").trim().toLowerCase(), text = editor.getText(), n = text.split(/\s+/).filter(Boolean).length;
    $("#count").textContent = `${n} ${n === 1 ? "word" : "words"}, ${Math.max(1, Math.round(n / 200))} min read`;
    $("#n-title").textContent = `${[...title].length}/60`; $("#n-desc").textContent = `${[...desc].length}/155`;
    $("#s-url").textContent = `${location.host} › news › ${slug}`; $("#s-title").textContent = title || "शीर्षक"; $("#s-desc").textContent = desc || "यहां ख़बर का सार दिखेगा।";
    ready(text.trim().length);
    const has = (s: string) => s.toLowerCase().includes(kw);
    const first = text.split("\n").find((p) => p.trim()) ?? "", imgs = [...$("#editor").querySelectorAll("img:not(.ProseMirror-separator)")];
    const rows: [boolean, string][] = [
      [[...title].length >= 25 && [...title].length <= 65, "Search title is 25 to 65 characters"], [[...desc].length >= 90 && [...desc].length <= 165, "Description is 90 to 165 characters"],
      ...(kw ? [[has(title), "Phrase is in the title"], [has(desc), "Phrase is in the description"], [has(first), "Phrase is in the first paragraph"]] as [boolean, string][] : []),
      [n >= 150, `${n} words written, 150 or more is better`], [n < 300 || $("#editor").querySelector("h2") !== null, "Long articles have headings"],
      [val("#points").trim().split("\n").filter(Boolean).length >= 2, "At least two key points"], [!!cover, "Has a cover image"], [imgs.every((i) => i.getAttribute("alt")), "Every image has a description"], [/^[a-z0-9-]{8,70}$/.test(slug) && !slug.startsWith("draft-"), "Address is short and readable"],
    ];
    $("#seo-checks").replaceChildren(...rows.map(([ok, t]) => { const li = document.createElement("li"); li.className = ok ? "ok" : "todo"; li.textContent = `${ok ? "Done" : "To do"}: ${t}`; return li; }));
  }
  const grow = (t: HTMLTextAreaElement) => { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; };
  for (const id of ["#title", "#dek"]) { const t = $<HTMLTextAreaElement>(id); t.addEventListener("input", () => grow(t)); t.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); id === "#title" ? $("#dek").focus() : focusBody("start"); } }); document.fonts.ready.then(() => grow(t)); grow(t); }
  seo(); tools();
  on("#as-markdown", () => view(!plainView));
  try { if (localStorage.getItem("write") === "markdown") view(true, false); } catch { /* The normal view then opens. */ }
}
