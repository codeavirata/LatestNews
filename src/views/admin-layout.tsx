import type { ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { Theme } from "@astryxdesign/core/theme";
import { now, one, settings, type Row } from "../db.ts";
import { atLeast } from "../lib/auth.ts";
import { dayKey } from "../lib/text.ts";
import { khabarTheme } from "../theme/khabar.js";
import { Icon, type IconName } from "./icons.tsx";
import { asset } from "./layout.tsx";

type Role = "writer" | "editor" | "admin";
type Tool = { href: string; label: string; role: Role; about?: string };
const tool = (href: string, label: string, role: Role, about?: string): Tool => ({ href, label, role, about });
const REVIEW = "/workspace/articles?status=review";
/** Everyday pages stand open. The rest wait folded under the name of the job they belong to. */
const NAV: { name: string; folded?: boolean; tools: Tool[] }[] = [
  { name: "", tools: [
    tool("/workspace", "Command center", "writer"),
    tool("/workspace/articles", "Articles", "writer"),
    tool(REVIEW, "Review", "editor", "Stories that wait for a yes before readers see them. Open one, read it, then publish."),
    tool("/workspace/home", "Home page", "editor", "Choose what readers see first."),
    tool("/workspace/planner", "Planner", "writer", "Who writes what, and when it goes out."),
  ] },
  { name: "AI", tools: [tool("/admin/agent", "News agent", "admin"), tool("/admin/autopublish", "Auto-publish", "admin")] },
  { name: "Readers", folded: true, tools: [tool("/admin/messages", "Messages", "admin", "What readers wrote through the contact page."), tool("/admin/analytics", "Analytics", "admin"), tool("/admin/newsletter", "Newsletter", "admin"), tool("/admin/users", "Users", "admin")] },
  { name: "Library", folded: true, tools: [tool("/workspace/media", "Media", "writer", "Every photo you can put in an article."), tool("/workspace/tags", "Tags", "editor"), tool("/workspace/series", "Series", "editor", "A series keeps the parts of one long story together."), tool("/admin/sections", "Sections", "admin")] },
  { name: "Site", folded: true, tools: [tool("/admin/settings", "Settings", "admin"), tool("/admin/ads", "Ads", "admin"), tool("/admin/email", "Email log", "admin", "Every email the site sent or tried to send."), tool("/admin/audit", "Audit log", "admin", "Who changed what, newest first."), tool("/admin/backup", "Backup", "admin")] },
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
  const about = NAV.flatMap((n) => n.tools).find((t) => t.href === path && t.label === title)?.about;
  const Links = ({ links }: { links: Tool[] }) => <>{links.map(({ href, label }) => <a key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}{waiting[href] > 0 && <span className="count">{waiting[href]}</span>}{state[href] && <span className={`state${state[href] === "Off" ? "" : " on"}`}>{state[href]}</span>}</a>)}</>;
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
        {!wide && <><header className="top">
          <button type="button" id="menu" aria-expanded="false" aria-controls="desk-nav"><Icon name="menu" />Menu</button>
          <a className="name" href="/" title="Open the site"><img src="/favicon.svg" alt="" width="32" height="32" />{s.site_name}</a>
          <form className="find" action="/workspace/articles" role="search"><Icon name="search" /><input type="search" name="q" placeholder="Find an article by headline" aria-label="Find an article by headline" /></form>
          <a className="site" href="/" target="_blank"><Icon name="open" />View site</a>
          <form method="post" action="/workspace/new"><button className="new"><Icon name="pen" />New article</button></form>
        </header>
        <aside className="side" id="desk-nav">
          <nav aria-label="Workspace">{NAV.map(({ name, folded, tools }) => {
            const links = tools.filter((n) => atLeast(user, n.role)), calls = links.reduce((n, l) => n + (waiting[l.href] ?? 0), 0);
            if (!links.length) return null;
            if (folded && links.length > 1) return <details key={name} open={links.some((n) => n.href === path)}><summary>{name}{calls > 0 && <span className="count">{calls}</span>}</summary><Links links={links} /></details>;
            return <div key={name}>{name && links.length > 1 && <p>{name}</p>}<Links links={links} /></div>;
          })}</nav>
          <form method="post" action="/logout"><p>{user.name}<span className="soft">{user.role[0].toUpperCase() + user.role.slice(1)}</span></p><button className="quiet">Sign out</button></form>
        </aside></>}
        <main id="main">
          <header className="head">{wide && <a className="back" href={path}><Icon name="back" />Articles</a>}<div className="named"><Heading level={1}>{title}</Heading>{about && <p className="soft">{about}</p>}</div><div className="acts">{actions}</div></header>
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
/** Rarely used steps, behind one button. */
export const Menu = ({ label = "More", icon, children }: { label?: string; icon?: IconName; children: ReactNode }) => <details className="menu"><summary>{icon && <Icon name={icon} />}{label}<Icon name="down" /></summary><div>{children}</div></details>;
/** Opens the page that asks before anything is deleted. */
export const DeleteLink = ({ id, title, back }: { id: number; title: string; back: string }) => <a className="icon drop-it" href={`/workspace/delete?${new URLSearchParams({ id: String(id), back })}`} aria-label={`Delete: ${title || "article without a headline"}`} title="Delete"><Icon name="trash" /></a>;

export { Field } from "./form.tsx";
export const Toggle = ({ label, name, on, hint }: { label: string; name: string; on: boolean; hint?: string }) => (
  <label className="toggle"><input type="checkbox" name={name} value="1" defaultChecked={on} /><span>{label}{hint && <span className="soft">{hint}</span>}</span></label>
);
