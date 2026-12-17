// Needs Valkey from .env (pnpm infra:up). Uses a fake model provider: no API key or network needed.
import { type CallRecord, ModelGateway, type Provider } from "@xyratek/ai";
import { Queue, QueueEvents, UnrecoverableError, Worker } from "bullmq";
import { afterAll, describe, expect, it } from "vitest";
import { redis } from "../src/connections.js";
import { systemProcessor } from "../src/processor.js";
import type { JobTypes } from "../src/queues.js";

const WS = "00000000-0000-4000-8000-000000000001";

function gateway(opts: { budgetUsd?: number } = {}) {
  const records: CallRecord[] = [];
  const provider: Provider = {
    name: "anthropic",
    trainsOnInputs: false,
    complete: async () => ({
      text: " OK\n",
      stopReason: "end_turn",
      usage: { inputTokens: 30, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 },
    }),
  };
  const gw = new ModelGateway({
    providers: { anthropic: provider },
    store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
    monthlyBudgetUsd: opts.budgetUsd ?? 5,
  });
  return { gw, records };
}

describe("system processor", () => {
  it("runs the model smoke test through the gateway", async () => {
    const { gw, records } = gateway();
    const run = systemProcessor(gw);
    const result = await run({ name: "model-smoke-test", data: { workspaceId: WS }, id: "7" } as never);
    expect(result).toMatchObject({ skipped: false, text: "OK", provider: "anthropic", model: "claude-haiku-5-5" });
    expect(records).toEqual([
      expect.objectContaining({ status: "ok", purpose: "smoke_test", jobId: "7", dataClass: "public" }),
    ]);
  });

  it("does not retry a refused call", async () => {
    const { gw } = gateway({ budgetUsd: 0 });
    const run = systemProcessor(gw);
    await expect(run({ name: "model-smoke-test", data: { workspaceId: WS } } as never)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it("reports a role with no API key as skipped, not failed", async () => {
    const { records } = gateway();
    const gw = new ModelGateway({
      providers: {},
      store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
      monthlyBudgetUsd: 5,
    });
    const result = await systemProcessor(gw)({ name: "model-smoke-test", data: { workspaceId: WS } } as never);
    expect(result).toMatchObject({ skipped: true, reason: expect.stringContaining("No anthropic provider") });
  });

  it("rejects unknown jobs without retrying", async () => {
    const { gw } = gateway();
    await expect(systemProcessor(gw)({ name: "nope", data: {} } as never)).rejects.toBeInstanceOf(UnrecoverableError);
  });
});

describe("queue round trip (Valkey)", () => {
  const prefix = `xyratek-test-${process.pid}-${Date.now()}`;
  const connections = [redis(), redis(), redis()];
  const [c1, c2, c3] = connections;
  const queue = new Queue("system", { connection: c1!, prefix });
  const events = new QueueEvents("system", { connection: c2!, prefix });
  const { gw } = gateway();
  const worker = new Worker("system", systemProcessor(gw), { connection: c3!, prefix });

  afterAll(async () => {
    await worker.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
    await Promise.all(connections.map((c) => c.quit()));
  });

  it("a queued smoke test is picked up and finished by a worker", async () => {
    await events.waitUntilReady();
    const data: JobTypes["model-smoke-test"]["data"] = { workspaceId: WS };
    const job = await queue.add("model-smoke-test", data);
    const result = await job.waitUntilFinished(events, 15_000);
    expect(result).toMatchObject({ text: "OK", costUsd: expect.any(Number) });
  });
});
