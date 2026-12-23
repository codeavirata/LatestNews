import type { Context } from "hono";
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";

/** Renders a page on the server. Pages may await data. Nothing here runs React in the reader's browser. */
export async function render(el: ReactNode): Promise<string> {
  let failed: unknown;
  const { prelude } = await prerender(el, { onError: (e) => { failed = e; } });
  if (failed) throw failed;
  return new Response(prelude as ReadableStream).text();
}
export const page = async (c: Context, el: ReactNode, status: 200 | 400 | 401 | 404 | 429 = 200) => c.html(await render(el), status);
