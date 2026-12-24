import "./setup.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { aiName, aiSettings, callJson } from "../src/agent/ai.ts";
import { spentToday, tryClaude } from "../src/agent/claude.ts";
import { QuotaError } from "../src/agent/gemini.ts";
import { findFacts } from "../src/agent/write.ts";
import { config } from "../src/config.ts";
import { migrate, run, setSetting, settings } from "../src/db.ts";

/* A pretend Claude that streams whatever the test sets, after a thinking block as the real one does. */
let text = "", stop = "end_turn", read = 1000, fail: { status: number; type: string; message: string } | null = null, asked: any[] = [], headers: any = {};
const server = createServer((req, res) => {
  let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
    const q = JSON.parse(b); asked.push(q); headers = req.headers;
    if (fail) { res.writeHead(fail.status, { "content-type": "application/json", "x-should-retry": "false" }); return void res.end(JSON.stringify({ type: "error", error: fail })); }
    const message = { id: "msg_1", type: "message", role: "assistant", model: q.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: read, output_tokens: 1 } };
    if (!q.stream) { res.setHeader("content-type", "application/json"); return void res.end(JSON.stringify({ ...message, content: [{ type: "text", text: "OK" }], stop_reason: "end_turn" })); }
    res.setHeader("content-type", "text/event-stream");
    const send = (o: any) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    send({ type: "message_start", message });
    send({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }); send({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "x" } }); send({ type: "content_block_stop", index: 0 });
    send({ type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }); send({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text } }); send({ type: "content_block_stop", index: 1 });
    send({ type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 2000 } }); send({ type: "message_stop" }); res.end();
  });
});
before(async () => { await new Promise<void>((r) => server.listen(0, r)); config.claudeBase = `http://localhost:${(server.address() as AddressInfo).port}`; await migrate(); });
after(() => { server.close(); server.closeAllConnections(); });
const ask = () => callJson<{ a: number }>("claude-haiku-5-5", "s", "u", { type: "OBJECT", required: ["a"], properties: { a: { type: "INTEGER" } } }, 0);

test("Gemini works until a Claude key is added, and an admin can go back to it", async () => {
  assert.equal(aiName(await settings()), "Gemini"); assert.match((await aiSettings()).agent_model_write, /^gemini/);
  config.claudeKey = "test"; assert.equal(aiName(await settings()), "Claude");
  const s = await aiSettings(); assert.equal(s.agent_model_facts, "claude-haiku-5-5"); assert.equal(s.agent_model_write, "claude-haiku-5-5");
  await setSetting("agent_ai", "gemini"); assert.match((await aiSettings()).agent_model_facts, /^gemini/); 
  await setSetting("agent_ai", "gemini-lite"); const l = await aiSettings(); assert.equal(l.agent_model_write, l.agent_model_facts); assert.equal(l.agent_daily_calls, l.agent_daily_calls_facts); await setSetting("agent_ai", "claude");
});
test("asks Claude in its own format and adds up the cost", async () => {
  text = '{"a":1}'; assert.deepEqual(await ask(), { a: 1 }); const q = asked.at(-1);
  assert.equal(headers.authorization, "Bearer test"); assert.equal(q.model, "claude-haiku-5-5"); assert.equal(q.output_config.effort, "low");
  assert.deepEqual(q.output_config.format, { type: "json_schema", schema: { type: "object", required: ["a"], properties: { a: { type: "integer" } }, additionalProperties: false } });
  for (const k of ["temperature", "top_p", "top_k"]) assert.ok(!(k in q)); assert.equal(q.messages.at(-1).role, "user");
  assert.ok(Math.abs((await spentToday()) - 0.0011) < 1e-9);
  read = 200_000; await ask(); read = 1000; assert.ok(Math.abs((await spentToday()) - 0.0011 - 0.105) < 1e-9);
  // Pictures travel in Claude's own shape.
  await callJson("claude-haiku-5-5", "s", [{ text: "x" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }], { type: "OBJECT", properties: {} }, 0);
  assert.deepEqual(asked.at(-1).messages[0].content[1], { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } });
});
test("many long reports stay below the length where Claude costs more", async () => {
  text = '{"names":[],"other_event":[],"facts":[],"disagreements":[],"flags":[]}';
  await findFacts("claude-haiku-5-5", 0, Array.from({ length: 8 }, (_, n) => ({ title: `ख़बर ${n}`, body: "क".repeat(14000), official: 1 })) as any);
  const q = asked.at(-1); assert.ok(q.messages[0].content.length < 62_000); assert.equal(q.output_config.effort, "medium"); assert.equal(q.output_config.format.schema.properties.facts.items.additionalProperties, false);
});
test("refusals, cut-off answers, bad keys, empty accounts and the daily limit are reported plainly", async () => {
  text = '{"a":1}'; stop = "refusal"; await assert.rejects(ask, /declined/); stop = "max_tokens"; await assert.rejects(ask, /no complete answer \(max_tokens\)/); stop = "end_turn";
  const quota = (re: RegExp) => (e: Error) => e instanceof QuotaError && re.test(e.message);
  fail = { status: 401, type: "authentication_error", message: "invalid x-api-key" }; await assert.rejects(ask, quota(/does not accept/)); await assert.rejects(() => tryClaude("claude-haiku-5-5"), quota(/does not accept/));
  fail = { status: 400, type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." }; await assert.rejects(ask, quota(/no credit left/)); fail = null;
  await tryClaude("claude-haiku-5-5");
  await run("update ai_usage set cost=0.5"); const n = asked.length; await assert.rejects(ask, quota(/Daily limit of \$0\.50/)); assert.equal(asked.length, n);
});
