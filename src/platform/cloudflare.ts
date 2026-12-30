import { env } from "cloudflare:workers";
import type { DurableStorage, WorkersAi } from "cloudflare:workers";
import type { Value } from "../types.ts";

/* The same functions as src/platform/node.ts, on a Durable Object with its own SQLite database. */
let storage: DurableStorage;
export const attach = (s: DurableStorage) => { storage = s; };

/** Cloudflare's own AI models. A pull request's trial copy has none. */
export const workersAi: { current: WorkersAi | null } = { current: env.AI ?? null };

const bind = (v: Value) => (typeof v === "boolean" ? Number(v) : v);
export async function execute(sql: string, args: Value[]) {
  const rows = storage.sql.exec(sql, ...args.map(bind)).toArray();
  const { n, id } = /^\s*(insert|update|delete)/i.test(sql) ? storage.sql.exec("select changes() n, last_insert_rowid() id").one() : { n: 0, id: 0 };
  return { rows, changes: Number(n), id: Number(id) };
}
export async function createTables(schema: string) { storage.sql.exec(schema); }

/** Every deploy has its own id, so browsers can keep files forever and still see updates. */
export const assetVersion = (_path: string) => String(env.VERSION?.id ?? "dev").slice(0, 8);

const jobs: (() => Promise<unknown>)[] = [];
/** An alarm gives each job its own time limit and its own share of requests to other sites. */
export function background(job: () => Promise<unknown>) { jobs.push(job); void storage.setAlarm(Date.now()); }
export async function runJobs() {
  await jobs.shift()?.().catch((e) => console.error("background job", e));
  if (jobs.length) await storage.setAlarm(Date.now());
}

/** Requests from Cloudflare cannot reach a private network, so there is nothing to look up. */
export const resolveHost = async (_host: string): Promise<string[]> => [];
export const proxyIp = (header: (name: string) => string | undefined) => header("cf-connecting-ip");
