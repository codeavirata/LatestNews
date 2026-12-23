const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const signedIn = document.body.dataset.signedIn === "1";
const post = (url, data) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

$("#theme")?.addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
});

/* Brings the current section into view in the scrolling row. */
const chip = $(".chips [aria-current]");
if (chip) chip.parentElement.scrollLeft = chip.offsetLeft - chip.parentElement.offsetLeft - 16;

/* Bookmarks: on the account when signed in, otherwise in this browser. */
const local = () => { try { return JSON.parse(localStorage.getItem("saved") || "[]"); } catch { return []; } };
const setLocal = (v) => { try { localStorage.setItem("saved", JSON.stringify(v.slice(0, 200))); } catch {} };
if (signedIn && local().length) post("/api/bookmarks/import", { ids: local() }).then((r) => { if (r.ok) { setLocal([]); if (location.pathname === "/bookmarks") location.reload(); } });

$$("[data-save]").forEach((b) => {
  const id = Number(b.dataset.save);
  const show = (on) => { b.setAttribute("aria-pressed", on); $("span", b).textContent = on ? "सहेजी गई" : "बाद के लिए सहेजें"; };
  if (!signedIn) show(local().includes(id));
  b.addEventListener("click", async () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    if (signedIn) { const r = await post("/api/bookmarks", { id, on }).catch(() => null); if (!r?.ok) return; }
    else setLocal(on ? [id, ...local().filter((x) => x !== id)] : local().filter((x) => x !== id));
    show(on);
  });
});
const box = $("#local-saved");
if (box && !signedIn && local().length) fetch("/api/cards?ids=" + local().join(",")).then((r) => r.text()).then((h) => { if (h) box.innerHTML = h; });

$$("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); } catch { return; }
  const label = $("span", b), t = label.textContent; label.textContent = "लिंक कॉपी हो गया"; setTimeout(() => (label.textContent = t), 2000);
}));

/* Counts a read once it has been on screen for a few seconds. No cookies, no personal data. */
let ref = ""; try { ref = document.referrer ? new URL(document.referrer).host : ""; } catch {}
setTimeout(() => {
  if (document.visibilityState !== "visible") return;
  navigator.sendBeacon("/api/view", new Blob([JSON.stringify({ path: location.pathname, article: Number(document.body.dataset.article) || 0, ref: ref === location.host ? "" : ref })], { type: "application/json" }));
}, 4000);

$$("ins.adsbygoogle").forEach(() => { (window.adsbygoogle = window.adsbygoogle || []).push({}); });
