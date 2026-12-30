import { workersAi } from "#platform";
import { config } from "../config.ts";
import { DEFAULTS, settings } from "../db.ts";
import { askClaude } from "./claude.ts";
import { askCloudflare } from "./cloudflare.ts";
import { askGemini, type Effort, type Part } from "./gemini.ts";

export type Settings = Record<string, string>;
export interface Choice { id: string; name: string; paid: boolean; about: string }
/** What an admin can choose from. */
export const CHOICES: Choice[] = [
  { id: "cloudflare", name: "Cloudflare Workers AI", paid: false, about: "Google's open model Gemma 4, run by Cloudflare. It writes the stories. Gemini Flash-Lite still reads, sorts and checks, while its key is set. The free allowance is shared with your other Cloudflare sites." },
  { id: "claude", name: "Claude Haiku 5.5", paid: true, about: "Paid by use, roughly 2 to 3 US cents a story. No fixed number of stories a day, only the daily limit you set below." },
  { id: "gemini", name: "Gemini Flash", paid: false, about: "The fuller writer of the two free ones. Google's free plan allows few writing calls a day, about 10 to 20 stories." },
  { id: "gemini-lite", name: "Gemini Flash-Lite", paid: false, about: "Quicker, with many more stories a day, but simpler writing." },
];
const CLAUDE_MODEL = "claude-haiku-5-5", CLOUDFLARE_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export const hasKey = (id: string) => !!(id === "cloudflare" ? workersAi.current : id === "claude" ? config.claudeKey : config.geminiKey);
export const hasAi = () => CHOICES.some((c) => hasKey(c.id));
/** The AI in use: the one an admin chose, or the first that can work while the chosen one cannot. */
export const inUse = (s: Settings): Choice => {
  const chosen = CHOICES.find((c) => c.id === s.agent_ai) ?? CHOICES[0];
  return hasKey(chosen.id) ? chosen : CHOICES.find((c) => hasKey(c.id)) ?? chosen;
};
export const usesClaude = (s: Settings) => inUse(s).id === "claude";
export const usesCloudflare = (s: Settings) => inUse(s).id === "cloudflare";
export const aiName = (s: Settings) => (usesClaude(s) ? "Claude" : usesCloudflare(s) ? "Workers AI" : "Gemini");
/** The model for small jobs, such as photos and suggestions. Gemini's light one has the largest free limit. */
export const lightModel = (s: Settings) => (usesClaude(s) ? CLAUDE_MODEL : usesCloudflare(s) && !hasKey("gemini") ? CLOUDFLARE_MODEL : DEFAULTS.agent_model_facts);
/** The settings, with the models of the AI in use. */
export async function aiSettings(): Promise<Settings> {
  const s = await settings(), { id } = inUse(s);
  if (id === "claude") return { ...s, agent_model_facts: CLAUDE_MODEL, agent_model_write: CLAUDE_MODEL };
  // Reading takes far more words than writing, so Gemini keeps doing it while it can. That leaves the free allowance for the stories.
  if (id === "cloudflare") return { ...s, agent_model_write: CLOUDFLARE_MODEL, ...(hasKey("gemini") ? {} : { agent_model_facts: CLOUDFLARE_MODEL }) };
  return id === "gemini-lite" ? { ...s, agent_model_write: s.agent_model_facts, agent_daily_calls: s.agent_daily_calls_facts } : { ...s };
}

/** Asks the AI that owns `model` for JSON. `dailyCap` counts Gemini calls. Claude has a limit in money instead, and Workers AI one in neurons. */
export const callJson = <T>(model: string, system: string, user: string | Part[], schema: object, dailyCap: number, effort?: Effort): Promise<T> =>
  model.startsWith("@cf/") ? askCloudflare<T>(model, system, user, schema, effort) : model.startsWith("claude-") ? askClaude<T>(model, system, user, schema, effort) : askGemini<T>(model, system, user, schema, dailyCap, effort);
