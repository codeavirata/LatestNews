import { readFileSync } from "node:fs";
import { all, db, migrate, one, run } from "../src/db.ts";
import { fold, parseList, plain } from "../src/lib/text.ts";

const path = process.argv[2];
if (!path) { console.error("Usage: npm run restore -- backup.json"); process.exit(1); }
const data = JSON.parse(readFileSync(path, "utf8"));
if (data.format !== 1) throw new Error("This is not a backup file from this site.");
await migrate();
if ((await one("select 1 from users")) || (await one("select 1 from articles"))) throw new Error("The database is not empty. Restore into a new one.");
await db.execute("pragma foreign_keys=off");
for (const [table, rows] of Object.entries<any[]>(data.tables)) {
  const cols = new Set((await all(`pragma table_info(${table})`)).map((c) => c.name));
  if (!cols.size) throw new Error(`Unknown table in backup: ${table}`);
  await run(`delete from ${table}`);
  for (const r of rows) {
    const k = Object.keys(r).filter((c) => cols.has(c));
    await run(`insert into ${table}(${k.join(",")}) values(${k.map(() => "?").join(",")})`, ...k.map((c) => (r[c]?.base64 !== undefined ? Buffer.from(r[c].base64, "base64") : r[c])));
  }
  console.log(`${table}: ${rows.length}`);
}
// Reports and stories are not backed up, so drop links to them.
await run("update articles set cluster_id=null");
await run("delete from article_fts");
for (const a of await all("select id,title,dek,body,tags from articles"))
  await run("insert into article_fts(rowid,title,dek,body,tags) values(?,?,?,?,?)", a.id, fold(a.title), fold(a.dek), fold(plain(a.body)), fold(parseList(a.tags).join(" ")));
console.log("Restored. Create an admin link with: npm run invite-admin -- you@example.com");
