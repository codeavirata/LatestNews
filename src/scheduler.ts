import { now, one, run, settings } from "./db.ts";
import { publishDue } from "./lib/content.ts";
import { inQueue, publishQueued } from "./agent/auto.ts";
import { background } from "#platform";
import { hasAi } from "./agent/ai.ts";
import { fillPhoto } from "./agent/photos.ts";
import { agentRunning, closeLostRuns, flushFetched, startAgent } from "./agent/run.ts";

/** Publishes scheduled articles and starts the agent when its interval has passed. */
export async function tick() {
  await publishQueued();
  await publishDue(await inQueue());
  await run("delete from outbox where created_at<?", now() - 90 * 864e5);
  await run("delete from limits where until<?", now());
  await closeLostRuns();
  await flushFetched();
  const s = await settings();
  if (!agentRunning() && hasAi()) background(fillPhoto);
  if (s.agent_enabled !== "1") return;
  const last = await one("select started_at from agent_runs order by id desc limit 1");
  if (!last || now() - Number(last.started_at) >= Number(s.agent_interval_min) * 60e3) await startAgent("schedule");
}
