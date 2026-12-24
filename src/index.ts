import { serve, type HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { app } from "./app.tsx";
import { config } from "./config.ts";
import { migrate, one } from "./db.ts";
import { createInvite } from "./lib/auth.ts";
import { tick } from "./scheduler.ts";

/* Starts the site on Node. src/worker.ts does the same on Cloudflare, which serves public/ and compresses by itself. */
await migrate();
if (config.adminEmail && !(await one("select 1 from users where role='admin'"))) {
  console.log(`\nNo admin yet. Open this link once to set your password:\n${await createInvite(config.adminEmail, "admin", null)}\n`);
}
const server = new Hono<{ Bindings: HttpBindings }>();
const files = (cache: string) => serveStatic({ root: "./public", onFound: (_p, c) => { c.header("cache-control", cache); c.header("x-content-type-options", "nosniff"); } });
server.use(compress());
for (const dir of ["css", "js", "fonts"]) server.use(`/${dir}/*`, files("public, max-age=31536000, immutable"));
server.use("/stock/*", files("public, max-age=604800"));
for (const f of ["/favicon.svg", "/og.png", "/logo.png"]) server.get(f, files("public, max-age=86400"));
server.all("*", (c) => app.fetch(c.req.raw, c.env));
serve({ fetch: server.fetch, port: config.port }, (i) => console.log(`Listening on port ${i.port} for ${config.siteUrl}`));
setInterval(() => tick().catch((e) => console.error("tick", e)), 60_000);
