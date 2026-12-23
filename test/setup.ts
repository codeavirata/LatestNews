import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "news-")), "t.db")}`;
process.env.SITE_URL = "http://localhost:3000";
process.env.GEMINI_API_KEY = "test";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.CRON_SECRET = "s3cret";
