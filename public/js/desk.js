/* Small helpers for the staff pages. Every form also works without them. */
const all = document.querySelector("[data-all]");
if (all) {
  const boxes = [...document.querySelectorAll('input[name="id"][type="checkbox"]')];
  all.addEventListener("change", () => boxes.forEach((b) => (b.checked = all.checked)));
  boxes.forEach((b) => b.addEventListener("change", () => { const n = boxes.filter((x) => x.checked).length; all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; }));
}
document.querySelectorAll("form[data-auto] select").forEach((s) => s.addEventListener("change", () => s.form.requestSubmit()));
const menu = document.querySelector("#menu");
menu?.addEventListener("click", () => menu.setAttribute("aria-expanded", String(menu.getAttribute("aria-expanded") !== "true")));
