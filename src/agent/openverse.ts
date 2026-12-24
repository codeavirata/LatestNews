import { run, setSetting, settings } from "../db.ts";
import { apiJson } from "./fetch.ts";

/* Openverse, run by WordPress, searches several hundred million pictures that their makers released under open licences, most of them on Flickr.
   It allows almost no searches without an account, so the owner connects one with an email address on the News agent page. */

const API = "https://api.openverse.org/v1/";
/** What Openverse is told about the site when the owner connects it. The page shows both before anything is sent. */
export const APP = { name: "latestnews.naivebit.com photo search", description: "A Hindi news website looks for openly licensed photos to show beside its articles, with the maker's name and a link to the licence." };
export type OpenverseState = "off" | "waiting" | "on";
export const openverseState = (s: Record<string, string>): OpenverseState => (s.openverse_id && s.openverse_secret ? (s.openverse_on === "1" ? "on" : "waiting") : "off");

export async function connectOpenverse(email: string): Promise<void> {
  const r = await apiJson(`${API}auth_tokens/register/`, { json: { ...APP, name: `${APP.name} ${Date.now().toString(36)}`, email } });
  if (!r.client_id || !r.client_secret) throw new Error("Openverse sent no key");
  await setSetting("openverse_on", "0"); await setSetting("openverse_id", r.client_id); await setSetting("openverse_secret", r.client_secret);
}
export async function disconnectOpenverse(): Promise<void> {
  for (const k of ["openverse_on", "openverse_id", "openverse_secret"]) await setSetting(k, "");
}

let pass: { id: string; token: string; until: number } | null = null;
async function token(s: Record<string, string>): Promise<string> {
  if (pass?.id !== s.openverse_id || pass.until < Date.now()) {
    const r = await apiJson(`${API}auth_tokens/token/`, { form: { grant_type: "client_credentials", client_id: s.openverse_id, client_secret: s.openverse_secret } });
    pass = { id: s.openverse_id, token: r.access_token, until: Date.now() + (Number(r.expires_in) - 300) * 1000 };
  }
  return pass.token;
}
/** True once the link in Openverse's email was opened. Stories without a photo are then searched again. */
export async function checkOpenverse(): Promise<boolean> {
  const s = await settings(), r = await apiJson(`${API}rate_limit/`, { token: await token(s) });
  if (!r.verified) return false;
  if (s.openverse_on !== "1") { await setSetting("openverse_on", "1"); await run("update articles set photo_after=0 where cover_id is null and photo_after=8e15"); }
  return true;
}

export interface OpenPhoto { url: string; title: string; tags: string[]; by: string; license: string; site: string; source: string; width: number; height: number }
const NAMES: Record<string, string> = { flickr: "Flickr", stocksnap: "StockSnap", rawpixel: "rawpixel", nasa: "NASA" };
/** Licences for a site that shows ads and crops its pictures: no "non-commercial" and no "no changes". Pictures only marked as public domain are left out, because anyone can set that mark. */
export async function searchOpenverse(s: Record<string, string>, words: string): Promise<OpenPhoto[]> {
  const q = new URLSearchParams({ q: words.slice(0, 190), license: "by,by-sa,cc0", excluded_source: "wikimedia", extension: "jpg,jpeg,png", page_size: "20" });
  const r = await apiJson(`${API}images/?${q}`, { token: await token(s) });
  return (r.results ?? []).flatMap((p: any) => {
    const kind = ({ by: "CC BY", "by-sa": "CC BY-SA" } as Record<string, string>)[p.license], license = p.license === "cc0" ? "CC0" : kind && /^\d\.\d$/.test(p.license_version) ? `${kind} ${p.license_version}` : "";
    if (!license || p.mature || !/^https:/.test(p.url ?? "") || !/^https?:/.test(p.foreign_landing_url ?? "")) return [];
    return [{ url: p.url, title: String(p.title ?? ""), tags: (p.tags ?? []).map((t: any) => String(t.name)).slice(0, 12), by: String(p.creator ?? "").trim(), license, site: NAMES[p.source] ?? String(p.source ?? "Openverse"), source: p.foreign_landing_url, width: Number(p.width) || 0, height: Number(p.height) || 0 }];
  });
}
