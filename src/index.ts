import { serve } from "@hono/node-server";
import { app } from "./app.tsx";
import { config } from "./config.ts";
import { migrate, one } from "./db.ts";
import { createInvite } from "./lib/auth.ts";
import { tick } from "./scheduler.ts";

await migrate();
if (config.adminEmail && !(await one("select 1 from users where role='admin'"))) {
  console.log(`\nNo admin yet. Open this link once to set your password:\n${await createInvite(config.adminEmail, "admin", null)}\n`);
}
serve({ fetch: app.fetch, port: config.port }, (i) => console.log(`Listening on port ${i.port} for ${config.siteUrl}`));
setInterval(() => tick().catch((e) => console.error("tick", e)), 60_000);
