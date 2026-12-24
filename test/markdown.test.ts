import assert from "node:assert/strict";
import { test } from "node:test";
import { block, tidy, toHtml, type Doc } from "../src/client/markdown.ts";

const t = (text: string, ...marks: string[]): Doc => ({ type: "text", text, ...(marks.length && { marks: marks.map((type) => ({ type })) }) }), p = (...content: Doc[]): Doc => ({ type: "paragraph", content });
const link = (text: string, href: string, ...marks: string[]): Doc => ({ type: "text", text, marks: [...marks.map((type) => ({ type })), { type: "link", attrs: { href } }] });
const back = (n: Doc) => toHtml(block(n)!).trim();
test("text goes to Markdown and back unchanged", () => {
  assert.equal(block(p(t("मंत्री ने "), t("साफ़ ", "bold"), t("कहा"))), "मंत्री ने **साफ़** कहा");
  assert.equal(back(p(t("a*b_c [x] <b> #1 | 5 > 3 & `q` ~~"))), "<p>a*b_c [x] &lt;b&gt; #1 | 5 &gt; 3 &amp; `q` ~~</p>");
  for (const s of ["1. पहला", "- सूची", "# नहीं", "+ और", "> नहीं", "2) दो", "==="]) assert.match(back(p(t(s))), /^<p>/, s);
  assert.equal(back(p(t("यह भी पढ़ें: ", "bold"), link("ख़बर", "/news/a-b"))), '<p><strong>यह भी पढ़ें:</strong> <a href="/news/a-b">ख़बर</a></p>');
  assert.equal(back(p(t("एक"), { type: "hardBreak" }, t("दो"))), "<p>एक<br>दो</p>"); assert.equal(back(p(t("देखें https://example.com/a_b"))), "<p>देखें https://example.com/a_b</p>");
});
test("photos, videos and tables keep what they hold", () => {
  assert.equal(back({ type: "image", attrs: { src: "/media/12", alt: "नेता [मंच] पर" } }), '<img src="/media/12" alt="नेता [मंच] पर">');
  assert.match(back({ type: "video", attrs: { src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" } }), /^<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ"/);
  const cell = (s: string): Doc => ({ type: "tableCell", content: [p(t(s))] });
  assert.match(back({ type: "table", content: [{ type: "tableRow", content: [cell("शहर"), cell("दाम")] }, { type: "tableRow", content: [cell("दिल्ली"), cell("10|20")] }] }), /<td>दिल्ली<\/td>\s*<td>10\|20<\/td>/);
});
test("the page's first heading level is left to the headline", () => { assert.match(toHtml("# एक\n\n#### चार"), /<h2>एक<\/h2>\s*<h3>चार<\/h3>/); });
test("a space at the edge of bold text counts as the same text", () => { assert.deepEqual(tidy(p(t("यह भी: ", "bold"), t("ख़बर"))), p(t("यह भी:", "bold"), t(" ख़बर"))); });
