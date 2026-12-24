import type { ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { Theme } from "@astryxdesign/core/theme";
import { now, one, settings, type Row } from "../db.ts";
import { atLeast } from "../lib/auth.ts";
import { dayKey } from "../lib/text.ts";
import { khabarTheme } from "../theme/khabar.js";
import { Icon } from "./icons.tsx";
import { asset } from "./layout.tsx";

type Role = "writer" | "editor" | "admin";
const REVIEW = "/workspace/articles?status=review";
const NAV: [string, [string, string, Role][]][] = [
  ["", [["/workspace", "Dashboard", "writer"]]],
  ["Stories", [["/workspace/articles", "Articles", "writer"], [REVIEW, "Review", "editor"], ["/workspace/planner", "Planner", "writer"], ["/workspace/home", "Home page", "editor"], ["/workspace/media", "Media", "writer"], ["/workspace/series", "Series", "editor"], ["/workspace/tags", "Tags", "editor"]]],
  ["Automation", [["/admin/agent", "News agent", "admin"], ["/admin/autopublish", "Auto-publish", "admin"]]],
  ["Readers", [["/admin/analytics", "Analytics", "admin"], ["/admin/newsletter", "Newsletter", "admin"], ["/admin/messages", "Messages", "admin"], ["/admin/users", "Users", "admin"]]],
  ["Site", [["/admin/sections", "Sections", "admin"], ["/admin/ads", "Ads", "admin"], ["/admin/settings", "Settings", "admin"], ["/admin/audit", "Audit log", "admin"], ["/admin/email", "Email log", "admin"], ["/admin/backup", "Backup", "admin"]]],
];
const total = async (sql: string) => Number((await one(`select count(*) n from ${sql}`))!.n);

export const Desk = async ({ title, path, user, wide, actions, msg, err, children }: { title: string; path: string; user: Row; wide?: boolean; actions?: ReactNode; msg?: string; err?: string; children?: ReactNode }) => {
  const s = await settings(), waiting: Record<string, number> = {}, state: Record<string, string> = {};
  if (atLeast(user, "editor")) waiting[REVIEW] = await total("articles where status='review'");
  if (atLeast(user, "admin")) {
    waiting["/admin/messages"] = await total("messages where handled=0");
    state["/admin/agent"] = s.agent_enabled === "1" ? "On" : "Off";
    state["/admin/autopublish"] = s.autopublish !== "1" ? "Off" : Number(s.autopublish_paused_until) > now() ? "Paused" : s.autopublish_mode === "trial" ? "Trial" : "On";
  }
  const Links = ({ links }: { links: [string, string, Role][] }) => <>{links.map(([href, label]) => <a key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}{waiting[href] > 0 && <span className="count">{waiting[href]}</span>}{state[href] && <span className={`state${state[href] === "Off" ? "" : " on"}`}>{state[href]}</span>}</a>)}</>;
  return (
  <html lang="en" data-astryx-theme="khabar">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{`${title} | Workspace`}</title>
      <meta name="robots" content="noindex" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href={asset("/css/admin.css")} />
      <script src={asset("/js/theme.js")}></script>
      <script src={asset("/js/desk.js")} defer></script>
    </head>
    <body className={wide ? "wide" : undefined}>
      <Theme theme={khabarTheme}>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <button type="button" id="menu" aria-expanded="false" aria-controls="desk-nav"><Icon name="menu" />Menu</button>
          <a className="name" href="/workspace" lang="hi"><img src="/favicon.svg" alt="" width="32" height="32" />{s.site_name}</a>
          <form className="find" action="/workspace/articles" role="search"><Icon name="search" /><input type="search" name="q" placeholder="Find an article by headline" aria-label="Find an article by headline" /></form>
          <a className="site" href="/" target="_blank"><Icon name="open" />View site</a>
          <form method="post" action="/workspace/new"><button className="new">New article</button></form>
        </header>
        <aside className="side" id="desk-nav">
          <nav aria-label="Workspace">{NAV.map(([group, all]) => {
            const links = all.filter((n) => atLeast(user, n[2]));
            if (!links.length) return null;
            if (group === "Site") return <details key={group} open={links.some((n) => n[0] === path)}><summary>{group}</summary><Links links={links} /></details>;
            return <div key={group}>{group && <p>{group}</p>}<Links links={links} /></div>;
          })}</nav>
          <form method="post" action="/logout"><p>{user.name}<span className="soft">{user.role[0].toUpperCase() + user.role.slice(1)}</span></p><button className="quiet">Sign out</button></form>
        </aside>
        <main id="main">
          <header className="head"><Heading level={1}>{title}</Heading><div className="acts">{actions}</div></header>
          {msg && <Banner status="info" title={msg} />}{err && <Banner status="error" title={err} />}
          {children}
        </main>
      </Theme>
    </body>
  </html>
  );
};

export const when = (t: number | null) => (t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "Never");
/** A short time for lists: only the clock for today, and the year only when it is not this one. */
export const brief = (t: number | null) => {
  if (!t) return "Never";
  const o = { timeZone: "Asia/Kolkata" } as const, clock = new Date(t).toLocaleTimeString("en-IN", { ...o, timeStyle: "short" }), today = dayKey(), day = dayKey(t);
  return day === today ? clock : `${new Date(t).toLocaleDateString("en-IN", { ...o, day: "numeric", month: "short", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) })}, ${clock}`;
};
export const STATUS: Record<string, string> = { draft: "Draft", review: "In review", changes: "Changes asked", scheduled: "Scheduled", published: "Published", archived: "Unpublished" };
export const Status = ({ of }: { of: string }) => <span className={`st ${of}`}>{STATUS[of] ?? of}</span>;
/** Opens the page that asks before anything is deleted. */
export const DeleteLink = ({ id, title, back }: { id: number; title: string; back: string }) => <a className="icon drop-it" href={`/workspace/delete?${new URLSearchParams({ id: String(id), back })}`} aria-label={`Delete: ${title || "article without a headline"}`} title="Delete"><Icon name="trash" /></a>;

export { Field } from "./form.tsx";
export const Toggle = ({ label, name, on, hint }: { label: string; name: string; on: boolean; hint?: string }) => (
  <label className="toggle"><input type="checkbox" name={name} value="1" defaultChecked={on} /><span>{label}{hint && <span className="soft">{hint}</span>}</span></label>
);
