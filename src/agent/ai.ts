import { config } from "../config.ts";
import { settings } from "../db.ts";
import { askClaude } from "./claude.ts";
import { askGemini, type Effort, type Part } from "./gemini.ts";

export type Settings = Record<string, string>;
export interface Choice { id: string; name: string; paid: boolean; about: string }
/** What an admin can choose from. */
export const CHOICES: Choice[] = [
  { id: "claude", name: "Claude Haiku 5.5", paid: true, about: "Paid by use, roughly 2 to 3 US cents a story. No fixed number of stories a day, only the daily limit you set below." },
  { id: "gemini", name: "Gemini Flash", paid: false, about: "The fuller writer of the two free ones. Google's free plan allows few writing calls a day, about 10 to 20 stories." },
  { id: "gemini-lite", name: "Gemini Flash-Lite", paid: false, about: "Quicker, with many more stories a day, but simpler writing." },
];
const CLAUDE_MODEL = "claude-haiku-5-5";

export const hasKey = (id: string) => !!(id === "claude" ? config.claudeKey : config.geminiKey);
export const hasAi = () => hasKey("claude") || hasKey("gemini");
/** The AI in use: the one an admin chose, or one from the other company while the chosen one has no key. */
export const inUse = (s: Settings): Choice => {
  const chosen = CHOICES.find((c) => c.id === s.agent_ai) ?? CHOICES[0];
  return hasKey(chosen.id) ? chosen : CHOICES.find((c) => hasKey(c.id)) ?? chosen;
};
export const usesClaude = (s: Settings) => inUse(s).id === "claude";
export const aiName = (s: Settings) => (usesClaude(s) ? "Claude" : "Gemini");
/** The settings, with the models of the AI in use. */
export async function aiSettings(): Promise<Settings> {
  const s = await settings(), { id } = inUse(s);
  if (id === "claude") return { ...s, agent_model_facts: CLAUDE_MODEL, agent_model_write: CLAUDE_MODEL };
  return id === "gemini-lite" ? { ...s, agent_model_write: s.agent_model_facts, agent_daily_calls: s.agent_daily_calls_facts } : { ...s };
}

/** Asks the AI that owns `model` for JSON. `dailyCap` counts Gemini calls. Claude has a limit in money instead. */
export const callJson = <T>(model: string, system: string, user: string | Part[], schema: object, dailyCap: number, effort?: Effort): Promise<T> =>
  model.startsWith("claude-") ? askClaude<T>(model, system, user, schema, effort) : askGemini<T>(model, system, user, schema, dailyCap, effort);
