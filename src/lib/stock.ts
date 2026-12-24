import list from "./stock.json" with { type: "json" };

/** One photo for each section, beside its name in the list of sections. Stories never use these. */
export interface Stock { file: string; alt: string; author: string; license: string; license_url: string; source: string }
export const STOCK: Record<string, Stock[]> = list;
