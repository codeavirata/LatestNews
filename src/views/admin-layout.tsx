import type { ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { Theme } from "@astryxdesign/core/theme";
import { settings, type Row } from "../db.ts";
import { atLeast } from "../lib/auth.ts";
import { khabarTheme } from "../theme/khabar.js";
import { asset } from "./layout.tsx";

const NAV: [string, [string, string, "writer" | "editor" | "admin"][]][] = [
  ["Newsroom", [["/workspace", "Articles", "writer"], ["/workspace?status=review", "Review", "editor"], ["/workspace/media", "Media", "writer"], ["/workspace/series", "Series", "editor"], ["/admin/agent", "News agent", "admin"]]],
  ["Readers", [["/admin", "Analytics", "admin"], ["/admin/newsletter", "Newsletter", "admin"], ["/admin/messages", "Messages", "admin"], ["/admin/users", "Users", "admin"]]],
  ["Site", [["/admin/ads", "Ads", "admin"], ["/admin/settings", "Settings", "admin"], ["/admin/audit", "Audit log", "admin"], ["/admin/email", "Email log", "admin"], ["/admin/backup", "Backup", "admin"]]],
];

export const Desk = async ({ title, path, user, wide, actions, msg, err, children }: { title: string; path: string; user: Row; wide?: boolean; actions?: ReactNode; msg?: string; err?: string; children?: ReactNode }) => (
  <html lang="en" data-astryx-theme="khabar">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{`${title} | Workspace`}</title>
      <meta name="robots" content="noindex" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href={asset("/css/admin.css")} />
      <script src={asset("/js/theme.js")}></script>
    </head>
    <body className={wide ? "wide" : undefined}>
      <Theme theme={khabarTheme}>
        <a className="skip" href="#main">Skip to content</a>
        <aside className="side">
          <a className="name" href="/" lang="hi"><img src="/favicon.svg" alt="" width="32" height="32" />{(await settings()).site_name}</a>
          <nav aria-label="Workspace">{NAV.map(([group, links]) => {
            const mine = links.filter((n) => atLeast(user, n[2]));
            return mine.length ? <div key={group}><p>{group}</p>{mine.map(([href, label]) => <a key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</a>)}</div> : null;
          })}</nav>
          <form method="post" action="/logout"><p>{user.name}<span className="soft">{user.role}</span></p><button className="quiet">Sign out</button></form>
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

export const when = (t: number | null) => (t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "Never");
export const STATUS: Record<string, string> = { draft: "Draft", review: "In review", changes: "Changes asked", scheduled: "Scheduled", published: "Published", archived: "Unpublished" };

export { Field } from "./form.tsx";
export const Toggle = ({ label, name, on, hint }: { label: string; name: string; on: boolean; hint?: string }) => (
  <label className="toggle"><input type="checkbox" name={name} value="1" defaultChecked={on} /><span>{label}{hint && <span className="soft">{hint}</span>}</span></label>
);
