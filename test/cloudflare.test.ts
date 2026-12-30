import "./setup.ts";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { workersAi } from "#platform";
import { aiName, aiSettings, callJson, lightModel } from "../src/agent/ai.ts";
import { spentToday } from "../src/agent/claude.ts";
import { neuronsToday, tryCloudflare } from "../src/agent/cloudflare.ts";
import { QuotaError } from "../src/agent/gemini.ts";
import { config } from "../src/config.ts";
import { migrate, run, settings } from "../src/db.ts";

/* A pretend Workers AI that answers in the shape the real one does. */
const MODEL = "@cf/google/gemma-4-26b-a4b-it", asked: { model: string; input: any }[] = [];
let content = '{"a":1}', stop = "stop", fail = "";
const pretend = { run: async (model: string, input: object) => { asked.push({ model, input }); if (fail) throw new Error(fail); return { choices: [{ finish_reason: stop, message: { content, reasoning: "hm" } }], usage: { prompt_tokens: 100, completion_tokens: 50, neurons: 80 } }; } };
const ask = (effort?: "high") => callJson<{ a: number }>(MODEL, "s", "u", { type: "OBJECT", required: ["a"], properties: { a: { type: "INTEGER" } } }, 0, effort);
before(migrate);

test("Workers AI writes, and Gemini reads while its key is set", async () => {
  assert.equal(aiName(await settings()), "Gemini"); workersAi.current = pretend;
  const s = await aiSettings(); assert.equal(aiName(s), "Workers AI"); assert.equal(s.agent_model_write, MODEL); assert.match(s.agent_model_facts, /^gemini/); assert.match(lightModel(s), /^gemini/);
  const key = config.geminiKey; config.geminiKey = ""; const alone = await aiSettings(); assert.equal(alone.agent_model_facts, MODEL); assert.equal(lightModel(alone), MODEL); config.geminiKey = key;
});
test("asks in Cloudflare's format, thinks only when told to, and counts neurons apart from Claude's money", async () => {
  assert.deepEqual(await ask("high"), { a: 1 }); const { input } = asked.at(-1)!;
  assert.equal(input.chat_template_kwargs.enable_thinking, true); assert.deepEqual(input.messages.map((m: any) => m.role), ["system", "user"]);
  assert.deepEqual(input.response_format.json_schema.schema, { type: "object", required: ["a"], properties: { a: { type: "integer" } }, additionalProperties: false });
  await ask(); assert.equal(asked.at(-1)!.input.chat_template_kwargs.enable_thinking, false);
  assert.equal(await neuronsToday(), 160); assert.equal(await spentToday(), 0);
  await callJson(MODEL, "s", [{ text: "x" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }], { type: "OBJECT", properties: {} }, 0);
  assert.equal(asked.at(-1)!.input.messages[1].content[1].image_url.url, "data:image/png;base64,AAAA");
});
test("a used-up allowance, the daily limit and broken answers are reported plainly", async () => {
  const quota = (re: RegExp) => (e: Error) => e instanceof QuotaError && re.test(e.message);
  fail = "3036: You have used up your daily free allocation of 10,000 neurons."; await assert.rejects(ask, quota(/allowance for today is used up/)); await assert.rejects(() => tryCloudflare(MODEL), quota(/used up/));
  fail = "5000: broken"; await assert.rejects(ask, /^Error: Workers AI: 5000: broken/); fail = "";
  stop = "length"; await assert.rejects(ask, /no complete answer \(length\)/); stop = "stop"; content = "{"; await assert.rejects(ask, /not valid JSON/); content = '{"a":1}';
  await run("update ai_usage set cost=2500"); const n = asked.length; await assert.rejects(ask, quota(/Daily limit of 2500 neurons/)); assert.equal(asked.length, n);
});
