import type { Child, FC } from "hono/jsx";
import { raw } from "hono/html";
import { settings, type Row } from "../db.ts";
import { atLeast } from "../lib/auth.ts";
import { asset } from "./layout.tsx";

const NAV: [string, string, "writer" | "editor" | "admin"][] = [
  ["/workspace", "Articles", "writer"], ["/workspace?status=review", "Review", "editor"], ["/workspace/media", "Media", "writer"], ["/workspace/series", "Series", "editor"],
  ["/admin", "Analytics", "admin"], ["/admin/agent", "News agent", "admin"], ["/admin/users", "Users", "admin"], ["/admin/newsletter", "Newsletter", "admin"], ["/admin/messages", "Messages", "admin"],
  ["/admin/ads", "Ads", "admin"], ["/admin/settings", "Settings", "admin"], ["/admin/audit", "Audit log", "admin"], ["/admin/email", "Email log", "admin"], ["/admin/backup", "Backup", "admin"],
];
export const Desk = async ({ title, path, user, children, msg, err, wide, actions }: { title: string; path: string; user: Row; children?: Child; msg?: string; err?: string; wide?: boolean; actions?: Child }) => (
  <>
    {raw("<!DOCTYPE html>")}
    <html lang="en">
      <head>
        <meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="robots" content="noindex" />
        <title>{`${title} | ${(await settings()).site_name}`}</title>
        <link rel="icon" href="/favicon.svg" /><link rel="stylesheet" href={asset("/css/admin.css")} /><script src={asset("/js/theme.js")}></script>
      </head>
      <body class={wide ? "wide" : ""}>
        <a class="skip" href="#main">Skip to content</a>
        <aside class="side">
          <a class="name" href="/">{(await settings()).site_name}</a>
          <nav aria-label="Workspace">{NAV.filter((n) => atLeast(user, n[2])).map(([href, label]) => <a href={href} aria-current={path === href ? "page" : undefined}>{label}</a>)}</nav>
          <form method="post" action="/logout"><p>{user.name}<br /><span class="soft">{user.role}</span></p><button class="quiet">Sign out</button></form>
        </aside>
        <main id="main">
          <header class="head"><h1>{title}</h1><div class="acts">{actions}</div></header>
          {msg && <p class="msg" role="status">{msg}</p>}{err && <p class="msg err" role="alert">{err}</p>}
          {children}
        </main>
      </body>
    </html>
  </>
);

export const when = (t: number | null) => (t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "Never");
export const STATUS: Record<string, string> = { draft: "Draft", review: "In review", changes: "Changes asked", scheduled: "Scheduled", published: "Published", archived: "Unpublished" };

export const Field: FC<{ label: string; name: string; value?: any; type?: string; hint?: string; [k: string]: any }> = ({ label, name, value, type = "text", hint, ...rest }) => (
  <div class="field"><label for={`f-${name}`}>{label}</label><input id={`f-${name}`} name={name} type={type} value={value} {...rest} />{hint && <span class="soft">{hint}</span>}</div>
);
export const Toggle: FC<{ label: string; name: string; on: boolean; hint?: string }> = ({ label, name, on, hint }) => (
  <label class="toggle"><input type="checkbox" name={name} value="1" checked={on} /><span>{label}{hint && <span class="soft">{hint}</span>}</span></label>
);
