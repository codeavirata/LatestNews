import { migrate } from "../src/db.ts";
import { createInvite, validEmail } from "../src/lib/auth.ts";

const email = (process.argv[2] ?? "").toLowerCase();
if (!validEmail(email)) { console.error("Usage: npm run invite-admin -- you@example.com"); process.exit(1); }
await migrate();
console.log(await createInvite(email, "admin", null));
