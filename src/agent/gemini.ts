import { config } from "../config.ts";
import { one, run } from "../db.ts";

export class QuotaError extends Error {}
/** How hard the model should think. "high" leaves Gemini at its own default. */
export type Effort = "low" | "medium" | "high";
/** Text, or a picture as base64. */
export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

/** Google's daily quota resets at midnight Pacific time. */
export const quotaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(Date.now());
export const usedToday = async (model: string) => Number((await one("select calls from ai_usage where day=? and model=?", quotaDay(), model))?.calls ?? 0);

/** Asks Gemini for JSON. Google advises against setting a temperature for Gemini 3. The Lite model hardly thinks unless `thinking` asks it to. */
export async function askGemini<T>(model: string, system: string, user: string | Part[], schema: object, dailyCap: number, thinking?: Effort): Promise<T> {
  if (!config.geminiKey) throw new QuotaError("GEMINI_API_KEY is not set");
  if ((await usedToday(model)) >= dailyCap) throw new QuotaError(`Daily limit of ${dailyCap} calls reached for ${model}`);
  await run("insert into ai_usage(day,model,calls) values(?,?,1) on conflict(day,model) do update set calls=calls+1", quotaDay(), model);
  const ask = () => fetch(`${config.geminiBase}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", signal: AbortSignal.timeout(280_000),
    headers: { "content-type": "application/json", "x-goog-api-key": config.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: typeof user === "string" ? [{ text: user }] : user }],
      generationConfig: { responseMimeType: "application/json", responseSchema: schema, maxOutputTokens: 32768, ...(thinking && thinking !== "high" && /^gemini-[3-9]/.test(model) ? { thinkingConfig: { thinkingLevel: thinking } } : {}) },
    }),
  });
  let res = await ask();
  // Google often answers "overloaded" for a moment on the free plan.
  if (res.status === 500 || res.status === 503) { await new Promise((r) => setTimeout(r, 8000)); res = await ask(); }
  const data: any = await res.json().catch(() => ({}));
  if (res.status === 429) throw new QuotaError(`Google says the free limit for ${model} is used up for now`);
  if (!res.ok) throw new Error(`Gemini ${model}: ${data?.error?.message ?? `status ${res.status}`}`.slice(0, 300));
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("");
  if (!text || (cand.finishReason && cand.finishReason !== "STOP")) throw new Error(`Gemini ${model} returned no complete answer (${cand?.finishReason ?? data.promptFeedback?.blockReason ?? "empty"})`);
  try { return JSON.parse(text); } catch { throw new Error(`Gemini ${model} returned text that is not valid JSON`); }
}

export async function listModels(): Promise<string[]> {
  if (!config.geminiKey) throw new Error("GEMINI_API_KEY is not set on the server.");
  const res = await fetch(`${config.geminiBase}/models?pageSize=200`, { headers: { "x-goog-api-key": config.geminiKey }, signal: AbortSignal.timeout(20_000) });
  const d: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d?.error?.message ?? `Google answered with status ${res.status}`);
  return (d.models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes("generateContent")).map((m: any) => m.name.replace(/^models\//, ""));
}
