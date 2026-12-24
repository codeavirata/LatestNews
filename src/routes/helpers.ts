import type { Context } from "hono";

/** Back to a page after a form, with a line that says what happened. */
export const go = (c: Context, path: string, ok = "", err = "") => c.redirect(`${path}${ok || err ? `${path.includes("?") ? "&" : "?"}${new URLSearchParams({ ...(ok && { ok }), ...(err && { err }) })}` : ""}`, 303);
export const notes = (c: Context) => ({ msg: c.req.query("ok"), err: c.req.query("err") });
export const body = async (c: Context) => {
  const b = await c.req.parseBody({ all: true });
  return { has: (k: string) => b[k] !== undefined, get: (k: string, n = 500) => String([b[k]].flat()[0] ?? "").trim().slice(0, n), list: (k: string) => [b[k] ?? []].flat().map(String) };
};
export const num = (n: any) => Number(n ?? 0).toLocaleString("en-IN");
