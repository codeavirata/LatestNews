import { workersAi } from "#platform";
import { one, run, settings } from "../db.ts";
import { jsonSchema } from "./claude.ts";
import { QuotaError, type Effort, type Part } from "./gemini.ts";

/** Cloudflare counts its free allowance in "neurons": 10,000 a day for the whole account, from midnight UTC. https://developers.cloudflare.com/workers-ai/platform/pricing/ */
const day = () => new Date().toISOString().slice(0, 10);
export const neuronsToday = async () => Number((await one("select sum(cost) c from ai_usage where day=? and model like '@cf/%'", day()))?.c ?? 0);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function call(model: string, input: object): Promise<any> {
  if (!workersAi.current) throw new QuotaError("Workers AI works only when the site runs on Cloudflare");
  const ai = workersAi.current;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("Workers AI took too long to answer")), 280_000); });
  const ask = async () => { try { return await ai.run(model, input); } catch (e) { if (!/\b3040\b|capacity/i.test((e as Error).message)) throw e; await wait(8000); return ai.run(model, input); } };
  try { return await Promise.race([ask(), late]); } catch (e) {
    const m = (e as Error).message;
    if (/\b3036\b|\b4006\b|daily free allocation/i.test(m)) throw new QuotaError("Cloudflare's free AI allowance for today is used up. It starts again at 5:30 in the morning, Indian time");
    throw m.startsWith("Workers AI") ? e : new Error(`Workers AI: ${m}`.slice(0, 300));
  } finally { clearTimeout(timer); }
}

/** Asks a model on Cloudflare Workers AI for JSON. With `effort` above "low" it thinks first, which keeps it to the facts it was given. */
export async function askCloudflare<T>(model: string, system: string, user: string | Part[], schema: object, effort: Effort = "low"): Promise<T> {
  const most = Number((await settings()).agent_cf_neurons);
  if ((await neuronsToday()) >= most) throw new QuotaError(`Daily limit of ${most} neurons for Workers AI reached`);
  const content = typeof user === "string" ? user : user.map((p) => ("text" in p ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } }));
  const r = await call(model, {
    messages: [{ role: "system", content: system }, { role: "user", content }], max_completion_tokens: 16_000,
    response_format: { type: "json_schema", json_schema: { name: "answer", schema: jsonSchema(schema) } }, chat_template_kwargs: { enable_thinking: effort !== "low" },
  });
  const used = Number(r?.usage?.neurons ?? 0), c = r?.choices?.[0], text = c?.message?.content;
  await run("insert into ai_usage(day,model,calls,cost) values(?,?,1,?) on conflict(day,model) do update set calls=calls+1,cost=cost+excluded.cost", day(), model, used);
  console.log("workers ai", JSON.stringify({ read: r?.usage?.prompt_tokens, written: r?.usage?.completion_tokens, neurons: used, effort, stop: c?.finish_reason }));
  if (!text || c.finish_reason !== "stop") throw new Error(`Workers AI returned no complete answer (${c?.finish_reason ?? "empty"})`);
  try { return JSON.parse(text); } catch { throw new Error("Workers AI returned text that is not valid JSON"); }
}

/** Sends one tiny request, because only that shows whether today's allowance is left. */
export const tryCloudflare = (model: string) => call(model, { messages: [{ role: "user", content: "Reply with OK." }], max_completion_tokens: 20, chat_template_kwargs: { enable_thinking: false } });
