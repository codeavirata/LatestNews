/* Small helpers for the staff pages. Every form also works without them. */
const all = document.querySelector("[data-all]");
if (all) {
  const boxes = [...document.querySelectorAll('input[name="id"][type="checkbox"]')], picked = document.querySelector("[data-picked]");
  const count = () => {
    const n = boxes.filter((x) => x.checked).length;
    all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length;
    if (picked) picked.textContent = `${n} selected`;
  };
  all.addEventListener("change", () => { boxes.forEach((b) => (b.checked = all.checked)); count(); });
  boxes.forEach((b) => b.addEventListener("change", count));
  count();
}
// These lists apply at once, so their button is only for browsers without scripts.
document.querySelectorAll("form[data-auto] > button").forEach((b) => b.remove());
document.querySelectorAll("form[data-auto] select").forEach((s) => s.addEventListener("change", () => s.form.requestSubmit()));
const menu = document.querySelector("#menu");
menu?.addEventListener("click", () => menu.setAttribute("aria-expanded", String(menu.getAttribute("aria-expanded") !== "true")));
// On a short screen the open tool can be far down the list, so bring it into view.
const side = document.querySelector(".side"), here = side?.querySelector("[aria-current]");
if (here && here.offsetTop + 60 > side.clientHeight) side.scrollTop = here.offsetTop - side.clientHeight / 2;

// A menu closes once something in it is chosen, or when the person clicks elsewhere.
const shut = (keep) => document.querySelectorAll(".menu[open]").forEach((m) => { if (m !== keep) m.open = false; });
document.addEventListener("click", (e) => shut(e.target.closest(".menu > div") && !e.target.closest("button:not([data-stay]), a") ? e.target.closest(".menu") : e.target.closest(".menu > summary")?.parentElement));
document.addEventListener("keydown", (e) => { const m = document.querySelector(".menu[open]"); if (e.key === "Escape" && m) { m.open = false; m.querySelector("summary").focus(); } });
// A field with a mistake may stand in a folded part, where the browser cannot point at it.
document.addEventListener("invalid", (e) => { const d = e.target.closest("details:not([open])"); if (d) d.open = true; }, true);
