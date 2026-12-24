import { DurableObject, type Env } from "cloudflare:workers";
import { app } from "./app.tsx";
import { config, isHttps } from "./config.ts";
import { migrate } from "./db.ts";
import { attach, runJobs } from "./platform/cloudflare.ts";
import { tick } from "./scheduler.ts";

/** The whole site: pages, database, images and news agent. There is one, so nothing can run twice. */
export class Site extends DurableObject {
  constructor(ctx: ConstructorParameters<typeof DurableObject>[0], env: Env) {
    super(ctx, env);
    attach(ctx.storage);
    void ctx.blockConcurrencyWhile(migrate);
  }
  fetch(request: Request) { return app.fetch(request); }
  tick() { return tick(); }
  alarm() { return runJobs(); }
}

/* Pages that look the same for everyone who is not signed in. */
const PRIVATE = /^\/(account|admin|workspace|login|signup|forgot|reset|invite|auth|newsletter|bookmarks|contact|search|api|cron|setup|healthz)(\/|$)/;
const KEEP_SECONDS = 60;

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const site = () => env.SITE.get(env.SITE.idFromName("main"), { locationHint: "apac" }).fetch(request);
    const url = new URL(request.url);
    // Only requests that came through Cloudflare carry cf-ray, so a copy on your own computer still opens over http.
    if (url.protocol === "http:" && isHttps && url.hostname === new URL(config.siteUrl).hostname && request.headers.has("cf-ray")) { url.protocol = "https:"; return Response.redirect(url.toString(), 301); }
    if (request.method !== "GET" || PRIVATE.test(url.pathname) || /(^|;\s*)(__Host-)?sid=/.test(request.headers.get("cookie") ?? "")) return site();
    // Only the page number changes what these pages show, so other parts of the address do not make new copies.
    const page = url.searchParams.get("page"), key = new Request(url.origin + url.pathname + (page ? `?page=${encodeURIComponent(page)}` : ""));
    const cache = (caches as unknown as { default: Cache }).default;
    const kept = await cache.match(key);
    if (kept) return forBrowser(kept);
    const fresh = await site();
    if (fresh.status !== 200 || fresh.headers.has("set-cookie")) return fresh;
    const copy = new Response(fresh.clone().body, fresh);
    copy.headers.set("x-browser-cache", fresh.headers.get("cache-control") ?? "no-cache");
    copy.headers.set("cache-control", `public, max-age=${KEEP_SECONDS}`);
    ctx.waitUntil(cache.put(key, copy));
    return fresh;
  },
  async scheduled(_event: unknown, env: Env) { await env.SITE.get(env.SITE.idFromName("main"), { locationHint: "apac" }).tick(); },
};
function forBrowser(kept: Response): Response {
  const r = new Response(kept.body, kept);
  r.headers.set("cache-control", r.headers.get("x-browser-cache") ?? "no-cache");
  r.headers.delete("x-browser-cache");
  return r;
}
