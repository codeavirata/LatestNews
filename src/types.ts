import type { Row } from "./db.ts";
export type Env = { Variables: { user: Row | null } };
/** What a database column can hold. */
export type Value = string | number | boolean | null | ArrayBuffer | Uint8Array;
