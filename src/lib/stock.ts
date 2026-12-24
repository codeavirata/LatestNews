import { settings, type Row } from "../db.ts";
import list from "./stock.json" with { type: "json" };

/** A photo of a section, for stories that have none of their own. Always shown as a symbolic picture, with its credit. */
export interface Stock { file: string; alt: string; author: string; license: string; license_url: string; source: string }
export const STOCK: Record<string, Stock[]> = list;

/** Gives each story without a photo one from its section. A picture appears once per list; later stories go without. */
export async function dress(items: Row[]): Promise<Row[]> {
  if ((await settings()).stock_photos !== "1") return items;
  const seen = new Set<string>();
  return items.map((a) => {
    const all = STOCK[a.category] ?? [], pick = all[a.id % (all.length || 1)];
    if (a.cover_id || !pick || seen.has(pick.file)) return a;
    seen.add(pick.file);
    return { ...a, stock: pick };
  });
}
