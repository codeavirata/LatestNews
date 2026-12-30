import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.ts";
import { one, run, settings } from "../db.ts";
import { QuotaError, quotaDay, type Effort, type Part } from "./gemini.ts";

/** US dollars per million tokens of Claude Haiku 5.5, read and written: https://platform.claude.com/docs/en/about-claude/pricing. Prompts over 100,000 tokens cost five times as much. */
const PRICE = { read: 0.1, written: 0.5, longFrom: 100_000, long: 5 };
const cost = (read: number, written: number) => ((read * PRICE.read + written * PRICE.written) / 1e6) * (read > PRICE.longFrom ? PRICE.long : 1);
/** What Claude has cost today, in US dollars, going by the token counts it reports. */
export const spentToday = async () => Number((await one("select sum(cost) c from ai_usage where day=? and model like 'claude-%'", quotaDay()))?.c ?? 0);

const client = () => {
  if (!config.claudeKey) throw new QuotaError("ANTHROPIC_API_KEY is not set");
  return new Anthropic({ apiKey: config.claudeKey, baseURL: config.claudeBase });
};
/** The schemas are written the way Gemini wants them. Claude takes plain JSON Schema, with nothing allowed beyond it. */
export const jsonSchema = (s: any): Record<string, unknown> => ({
  ...s, type: s.type.toLowerCase(),
  ...(s.items ? { items: jsonSchema(s.items) } : {}),
  ...(s.properties ? { properties: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, jsonSchema(v)])), additionalProperties: false } : {}),
});
type Picture = "image/jpeg" | "image/png" | "image/webp" | "image/gif";
const block = (p: Part): Anthropic.ContentBlockParam => "text" in p ? { type: "text", text: p.text } : { type: "image", source: { type: "base64", media_type: p.inlineData.mimeType as Picture, data: p.inlineData.data } };

/** A plain sentence for the run log. Errors that would stop every further call end the run. */
function explain(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new QuotaError("Anthropic does not accept the key in ANTHROPIC_API_KEY");
  if (e instanceof Anthropic.RateLimitError) return new QuotaError("Anthropic says the limit for this key is used up for now");
  if (e instanceof Anthropic.APIError) return /credit balance/i.test(e.message) ? new QuotaError("The Claude API account has no credit left. Add some at platform.claude.com") : new Error(`Claude: ${e.message}`.slice(0, 300));
  return e as Error;
}

/** Asks Claude for JSON. How hard it thinks is set by `effort`; it takes no temperature. */
export async function askClaude<T>(model: string, system: string, user: string | Part[], schema: object, effort: Effort = "low"): Promise<T> {
  const api = client(), most = Number((await settings()).agent_claude_cents) / 100;
  if ((await spentToday()) >= most) throw new QuotaError(`Daily limit of $${most.toFixed(2)} for Claude reached`);
  let m: Anthropic.Message;
  try {
    // Thinking counts toward max_tokens, so there is room for both. Only what is used is paid for.
    m = await api.messages.stream({
      model, max_tokens: 64_000, system, thinking: { type: "adaptive" },
      output_config: { effort, format: { type: "json_schema", schema: jsonSchema(schema) } },
      messages: [{ role: "user", content: typeof user === "string" ? user : user.map(block) }],
    }, { signal: AbortSignal.timeout(280_000) }).finalMessage();
  } catch (e) { throw explain(e); }
  const u = m.usage, read = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  await run("insert into ai_usage(day,model,calls,cost) values(?,?,1,?) on conflict(day,model) do update set calls=calls+1,cost=cost+excluded.cost", quotaDay(), model, cost(read, u.output_tokens));
  console.log("claude", JSON.stringify({ read, written: u.output_tokens, effort, stop: m.stop_reason }));
  if (m.stop_reason === "refusal") throw new Error("Claude declined to work on this text");
  const text = m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  if (m.stop_reason !== "end_turn" || !text) throw new Error(`Claude returned no complete answer (${m.stop_reason ?? "empty"})`);
  try { return JSON.parse(text); } catch { throw new Error("Claude returned text that is not valid JSON"); }
}

/** Sends one tiny request, because only that shows whether the account has credit. */
export async function tryClaude(model: string) {
  try { await client().messages.create({ model, max_tokens: 500, output_config: { effort: "low" }, messages: [{ role: "user", content: "Reply with OK." }] }, { signal: AbortSignal.timeout(30_000) }); } catch (e) { throw explain(e); }
}
