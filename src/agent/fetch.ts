import { resolveHost } from "#platform";
import { isIP } from "node:net";
import { config } from "../config.ts";

export const BOT = "HindiNewsDeskBot";
const UA = `${BOT}/1.0 (+${config.siteUrl}/terms)`;
const MAX_BYTES = 3_000_000;

function privateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:") && v.includes(".")) return privateIp(v.slice(7));
    return v === "::1" || v === "::" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("::ffff:");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128);
}
/** Links inside feeds come from outside, so they must not reach this server's own network. */
async function assertPublic(u: URL) {
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only web addresses can be fetched");
  if (process.env.ALLOW_PRIVATE_FETCH === "1") return;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) { if (privateIp(host)) throw new Error("Private address refused"); return; }
  if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY) return; // Names resolve at the proxy.
  if ((await resolveHost(host)).some(privateIp)) throw new Error("Private address refused");
}

async function get(url: URL, accept: string, more: { headers?: Record<string, string>; method?: string; body?: string } = {}) {
  await assertPublic(url);
  return fetch(url, { ...more, redirect: "manual", headers: { "user-agent": UA, accept, "accept-language": "hi,en;q=0.5", ...more.headers }, signal: AbortSignal.timeout(20_000) });
}
async function readBytes(res: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let n = 0;
  for await (const c of res.body as any as AsyncIterable<Uint8Array>) {
    n += c.length;
    if (n > MAX_BYTES) throw new Error("The response is too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readText(res: Response): Promise<string> {
  const buf = await readBytes(res);
  const cs = /charset=["']?([\w-]+)/i.exec(res.headers.get("content-type") ?? "")?.[1] ?? /encoding=["']([\w-]+)/i.exec(buf.subarray(0, 200).toString("latin1"))?.[1] ?? "utf-8";
  try { return new TextDecoder(cs).decode(buf); } catch { return buf.toString("utf8"); }
}

/* ---------- robots.txt ---------- */
interface Rule { allow: boolean; path: string }
export function parseRobots(txt: string, bot = BOT): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let cur: { agents: string[]; rules: Rule[] } | null = null, lastAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(raw.replace(/#.*/, ""));
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "user-agent") {
      if (!lastAgent || !cur) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(v.toLowerCase()); lastAgent = true;
    } else {
      if ((k === "allow" || k === "disallow") && cur && v) cur.rules.push({ allow: k === "allow", path: v });
      lastAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.includes(bot.toLowerCase()));
  return (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}
export function robotsAllows(rules: Rule[], path: string): boolean {
  let best: Rule | null = null;
  for (const r of rules) {
    const re = new RegExp("^" + r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$(?!$)/g, "\\$"));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best?.allow ?? true;
}
const robotsCache = new Map<string, { at: number; rules: Rule[] | "closed" }>();
async function assertAllowed(u: URL): Promise<void> {
  let c = robotsCache.get(u.origin);
  if (!c || Date.now() - c.at > 6 * 3600e3) {
    let rules: Rule[] | "closed" = "closed";
    try {
      let at = new URL("/robots.txt", u), res = await get(at, "text/plain");
      for (let i = 0; i < 4 && res.status >= 300 && res.status < 400 && res.headers.get("location"); i++) { at = new URL(res.headers.get("location")!, at); res = await get(at, "text/plain"); }
      if (res.ok) rules = parseRobots(await readText(res));
      else if (res.status >= 400 && res.status < 500 && res.status !== 429) rules = [];
    } catch { /* An unreachable robots.txt means: do not fetch. */ }
    c = { at: rules === "closed" ? Date.now() - 5.5 * 3600e3 : Date.now(), rules };
    robotsCache.set(u.origin, c);
  }
  if (c.rules === "closed") throw new Error(`Could not read robots.txt on ${u.host}, so nothing was fetched`);
  if (!robotsAllows(c.rules, u.pathname + u.search)) throw new Error(`robots.txt on ${u.host} does not allow this address`);
}

/** Follows redirects, checking robots.txt at every step. */
async function politeGet(url: string, accept: string): Promise<Response> {
  let u = new URL(url);
  for (let hop = 0; hop < 5; hop++) {
    await assertAllowed(u);
    const res = await get(u, accept);
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) { u = new URL(loc, u); continue; }
    if (!res.ok) throw new Error(`${u.host} answered with status ${res.status}`);
    return res;
  }
  throw new Error("Too many redirects");
}
export const politeFetch = async (url: string, accept = "*/*"): Promise<string> => readText(await politeGet(url, accept));
export const politeImage = async (url: string): Promise<Uint8Array> => new Uint8Array(await readBytes(await politeGet(url, "image/jpeg, image/png")));

/** For a service's public API, which is made for programs. robots.txt covers its pages, not its API. */
export async function apiJson(url: string, send: { token?: string; json?: object; form?: Record<string, string> } = {}): Promise<any> {
  const headers: Record<string, string> = send.token ? { authorization: `Bearer ${send.token}` } : {}, body = send.json ? JSON.stringify(send.json) : send.form && String(new URLSearchParams(send.form));
  if (body) headers["content-type"] = send.json ? "application/json" : "application/x-www-form-urlencoded";
  const res = await get(new URL(url), "application/json", { headers, ...(body && { method: "POST", body }) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered with status ${res.status}`);
  return JSON.parse(await readText(res));
}
