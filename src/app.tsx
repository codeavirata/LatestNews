import { timingSafeEqual } from "node:crypto";
import { serveStatic } from "@hono/node-server/serve-static";
import { Button } from "@astryxdesign/core/Button";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { config, isHttps } from "./config.ts";
import { settings } from "./db.ts";
import { loadUser, sha } from "./lib/auth.ts";
import { account } from "./routes/account.tsx";
import { admin } from "./routes/admin.tsx";
import { pub } from "./routes/public.tsx";
import { seo } from "./routes/seo.ts";
import { workspace } from "./routes/workspace.tsx";
import { tick } from "./scheduler.ts";
import type { Env } from "./types.ts";
import { Submit } from "./views/form.tsx";
import { Heading, Page } from "./views/layout.tsx";
import { page } from "./views/render.ts";

export const app = new Hono<Env>();
const LIMIT = 6_000_000;

app.use("*", compress());
app.use("*", async (c, next) => {
  if (Number(c.req.header("content-length") ?? 0) > LIMIT) return c.text("Too large", 413);
  // Browsers always say where a form came from. Refuse any that came from another site.
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const o = c.req.header("origin"), site = c.req.header("sec-fetch-site");
    if ((o && o !== new URL(config.siteUrl).origin) || (!o && site && site !== "same-origin")) return c.text("This request came from another site.", 403);
  }
  await next();
  const h = c.res.headers, staff = /^\/(admin|workspace)/.test(c.req.path);
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "strict-origin-when-cross-origin");
  h.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (isHttps) h.set("strict-transport-security", "max-age=31536000");
  // Ads load scripts from many Google hosts, so public pages relax only the script rules, and only while ads are on.
  const ads = !staff && (await settings()).ads_enabled === "1";
  h.set("content-security-policy", `${ads ? "" : "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self' https://accounts.google.com; "}object-src 'none'; base-uri 'self'; frame-ancestors 'self'`);
  if ((h.get("content-type") ?? "").startsWith("text/html")) h.set("cache-control", "private, no-cache");
});

app.use("/css/*", serveStatic({ root: "./public", onFound: (_p, c) => c.header("cache-control", "public, max-age=31536000, immutable") }));
app.use("/js/*", serveStatic({ root: "./public", onFound: (_p, c) => c.header("cache-control", "public, max-age=31536000, immutable") }));
app.use("/fonts/*", serveStatic({ root: "./public", onFound: (_p, c) => c.header("cache-control", "public, max-age=31536000, immutable") }));
for (const f of ["/favicon.svg", "/og.png", "/logo.png"]) app.get(f, serveStatic({ root: "./public", onFound: (_p, c) => c.header("cache-control", "public, max-age=86400") }));
app.get("/healthz", (c) => c.text("ok"));

app.post("/cron/tick", async (c) => {
  const got = Buffer.from(sha((c.req.header("authorization") ?? "").replace(/^Bearer /, ""))), want = Buffer.from(sha(config.cronSecret));
  if (!config.cronSecret || !timingSafeEqual(got, want)) return c.text("Not allowed", 403);
  await tick();
  return c.text("done");
});

app.route("/", seo);
app.use("*", loadUser);
app.route("/", account);
app.route("/", workspace);
app.route("/", admin);
app.route("/", pub);

app.notFound(async (c) => page(c, <Page title="यह पन्ना नहीं मिला" path={c.req.path} user={c.get("user") ?? null} noindex>
    <Heading h1>यह पन्ना नहीं मिला</Heading>
    <p className="lede">लिंक पुराना हो सकता है या ख़बर हटाई जा चुकी है।</p>
    <form className="searchbar" action="/search"><input type="search" name="q" aria-label="ख़बर खोजें" placeholder="ख़बर खोजें" /><Submit label="खोजें" /></form>
    <Button label="ताज़ा ख़बरें देखें" href="/latest" size="lg" />
  </Page>, 404));
app.onError((e, c) => { console.error(c.req.method, c.req.path, e); return c.html(`<!DOCTYPE html><html lang="hi"><meta charset="utf-8"><title>गड़बड़ी</title><p>यह पन्ना अभी नहीं खुल पाया। थोड़ी देर बाद फिर कोशिश करें।</p><p><a href="/">मुख्य पन्ना</a></p></html>`, 500); });
