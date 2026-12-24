import { timingSafeEqual } from "node:crypto";
import { Button } from "@astryxdesign/core/Button";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { config, isHttps } from "./config.ts";
import { one, settings } from "./db.ts";
import { createInvite, loadUser, sha } from "./lib/auth.ts";
import { account } from "./routes/account.tsx";
import { admin } from "./routes/admin.tsx";
import { autopublish } from "./routes/autopublish.tsx";
import { newsroom } from "./routes/newsroom.tsx";
import { pub } from "./routes/public.tsx";
import { seo } from "./routes/seo.ts";
import { workspace } from "./routes/workspace.tsx";
import { tick } from "./scheduler.ts";
import type { Env } from "./types.ts";
import { Submit } from "./views/form.tsx";
import { Heading, Page } from "./views/layout.tsx";
import { page } from "./views/render.ts";

export const app = new Hono<Env>();
const tooLarge = (c: Context) => c.text("Too large", 413);
/* Only staff send photos and long articles. The limits count what really arrives, whatever the headers claim. */
const large = bodyLimit({ maxSize: 6_000_000, onError: tooLarge }), small = bodyLimit({ maxSize: 100_000, onError: tooLarge });
/** Pages that ask for or show something private. They never carry ads, so they keep the strictest rules even when ads are on. */
const PRIVATE = /^\/(account|admin|workspace|login|signup|forgot|reset|invite|auth|newsletter|bookmarks|contact|setup|cron)(\/|$)/;

app.use("*", async (c, next) => {
  // Browsers always say where a form came from. Refuse any that came from another site.
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const o = c.req.header("origin"), site = c.req.header("sec-fetch-site");
    if ((o && o !== new URL(config.siteUrl).origin) || (!o && site && site !== "same-origin")) return c.text("This request came from another site.", 403);
  }
  // One address for each page: /desh/ leads to /desh.
  if (c.req.method === "GET" && /[^/]\/+$/.test(c.req.path) && !c.req.path.startsWith("//")) return c.redirect(new URL(c.req.url).pathname.replace(/\/+$/, "") + new URL(c.req.url).search, 301);
  await next();
  const h = c.res.headers, secret = PRIVATE.test(c.req.path);
  h.set("x-frame-options", "SAMEORIGIN");
  h.set("cross-origin-opener-policy", "same-origin-allow-popups");
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "strict-origin-when-cross-origin");
  h.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  // Trial copies of the site run on other addresses. Only the real one belongs in search results.
  if (new URL(c.req.url).hostname !== new URL(config.siteUrl).hostname) h.set("x-robots-tag", "noindex");
  if (isHttps) h.set("strict-transport-security", "max-age=31536000");
  // Ads load scripts from many Google hosts, so public pages relax only the script rules, and only while ads are on.
  const ads = !secret && (await settings()).ads_enabled === "1";
  h.set("content-security-policy", `${ads ? "" : "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src 'self' https://www.youtube-nocookie.com; form-action 'self' https://accounts.google.com; "}object-src 'none'; base-uri 'self'; frame-ancestors 'self'`);
  if ((h.get("content-type") ?? "").startsWith("text/html")) h.set("cache-control", "private, no-cache");
});

app.use("*", (c, next) => (/^\/(workspace|admin)\//.test(c.req.path) ? large : small)(c, next));

app.get("/healthz", (c) => c.text("ok"));

const holdsSecret = (c: Context) => {
  const got = Buffer.from(sha((c.req.header("authorization") ?? "").replace(/^Bearer /, ""))), want = Buffer.from(sha(config.cronSecret));
  return !!config.cronSecret && timingSafeEqual(got, want);
};
app.post("/cron/tick", async (c) => {
  if (!holdsSecret(c)) return c.text("Not allowed", 403);
  await tick();
  return c.text("done");
});
/** Gives the first admin's invite link to whoever holds the server's secret. Closed once there is an admin. */
app.post("/setup/admin", async (c) => {
  if (!holdsSecret(c)) return c.text("Not allowed", 403);
  if (!config.adminEmail) return c.text("Set ADMIN_EMAIL first.", 400);
  if (await one("select 1 from users where role='admin'")) return c.text("There is an admin already.", 409);
  return c.text(await createInvite(config.adminEmail, "admin", null));
});

app.route("/", seo);
app.use("*", loadUser);
app.route("/", account);
app.route("/", workspace);
app.route("/", newsroom);
app.route("/", admin);
app.route("/", autopublish);
app.route("/", pub);

app.notFound(async (c) => page(c, <Page title="यह पन्ना नहीं मिला" path={c.req.path} user={c.get("user") ?? null} noindex>
    <div className="sheet"><Heading h1>यह पन्ना नहीं मिला</Heading>
    <p className="lede">लिंक पुराना हो सकता है या ख़बर हटाई जा चुकी है।</p>
    <form className="searchbar" action="/search"><input type="search" name="q" aria-label="ख़बर खोजें" placeholder="ख़बर खोजें" /><Submit label="खोजें" /></form>
    <Button label="ताज़ा ख़बरें देखें" href="/latest" size="lg" /></div>
  </Page>, 404));
app.onError((e, c) => { console.error(c.req.method, c.req.path, e); return c.html(`<!DOCTYPE html><html lang="hi"><meta charset="utf-8"><title>गड़बड़ी</title><p>यह पन्ना अभी नहीं खुल पाया। थोड़ी देर बाद फिर कोशिश करें।</p><p><a href="/">मुख्य पन्ना</a></p></html>`, 500); });
