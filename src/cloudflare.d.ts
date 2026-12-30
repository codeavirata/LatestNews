/** Only the parts of Cloudflare's runtime that this project uses. */
declare module "cloudflare:workers" {
  export interface DurableStorage {
    sql: { exec(sql: string, ...args: unknown[]): { toArray(): Record<string, any>[]; one(): Record<string, any> } };
    setAlarm(at: number): Promise<void>;
  }
  export interface WorkersAi { run(model: string, input: object): Promise<any> }
  export interface Env { VERSION?: { id: string }; AI?: WorkersAi; SITE: SiteNamespace }
  interface SiteNamespace {
    idFromName(name: string): unknown;
    get(id: unknown, options?: { locationHint?: string }): { fetch(request: Request): Promise<Response>; tick(): Promise<void> };
  }
  export const env: Env;
  export class DurableObject {
    constructor(ctx: { storage: DurableStorage; blockConcurrencyWhile(fn: () => Promise<void>): Promise<void> }, env: Env);
    protected ctx: { storage: DurableStorage };
  }
}
