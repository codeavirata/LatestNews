import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { dirname } from "node:path";
import { createClient } from "@libsql/client";
import { config } from "../config.ts";
import type { Value } from "../types.ts";

/* What the site needs from its host when it runs on Node. src/platform/cloudflare.ts has the same functions for Cloudflare. */
const file = config.databaseUrl.startsWith("file:");
if (file) mkdirSync(dirname(config.databaseUrl.slice(5)) || ".", { recursive: true });
const db = createClient({ url: config.databaseUrl, authToken: config.databaseToken });

export async function execute(sql: string, args: Value[]) {
  const r = await db.execute({ sql, args });
  return { rows: r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]]))), changes: r.rowsAffected, id: Number(r.lastInsertRowid ?? 0) };
}
export async function createTables(schema: string) {
  if (file) await db.execute("pragma journal_mode=wal");
  await db.execute("pragma foreign_keys=on");
  await db.executeMultiple(schema);
}

/** Cloudflare's AI models are there only when the site runs on Cloudflare. */
export const workersAi: { current: { run(model: string, input: object): Promise<any> } | null } = { current: null };

const versions = new Map<string, string>();
/** Changes when the file does, so browsers can keep files forever and still see updates. */
export function assetVersion(path: string): string {
  if (!versions.has(path)) versions.set(path, existsSync(`public${path}`) ? createHash("sha1").update(readFileSync(`public${path}`)).digest("hex").slice(0, 8) : "0");
  return versions.get(path)!;
}

/** Work that goes on after the response has been sent. */
export function background(job: () => Promise<unknown>) { job().catch((e) => console.error("background job", e)); }

export const resolveHost = async (host: string): Promise<string[]> => (await lookup(host, { all: true })).map((a) => a.address);
export const proxyIp = (header: (name: string) => string | undefined) => (config.trustProxy ? header("x-forwarded-for")?.split(",").at(-1)?.trim() : undefined);
