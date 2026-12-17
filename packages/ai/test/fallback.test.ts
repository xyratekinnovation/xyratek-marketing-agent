import { describe, expect, it, vi } from "vitest";
import {
  ModelCallFailed,
  ModelGateway,
  ProviderUnavailable,
  RateLimiter,
  type CallRecord,
  type Provider,
  type ProviderName,
} from "../src/index.js";

const WS = "00000000-0000-4000-8000-000000000001";
const usage = { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 };

function provider(name: ProviderName, opts: { free?: boolean; fail?: () => Error } = {}) {
  const complete = vi.fn(async () => {
    if (opts.fail) throw opts.fail();
    return { text: `from ${name}`, stopReason: "stop", usage };
  });
  const p: Provider = { name, trainsOnInputs: opts.free ?? false, free: opts.free, complete };
  return { p, complete };
}

function setup(gemini: ReturnType<typeof provider>, clock = { t: 0 }) {
  const records: CallRecord[] = [];
  const claude = provider("anthropic");
  const gateway = new ModelGateway({
    providers: { gemini: gemini.p, anthropic: claude.p },
    store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
    monthlyBudgetUsd: 5,
    now: () => clock.t,
  });
  return { gateway, records, claude, clock };
}

const bulk = (dataClass: "public" | "personal" = "public") => ({
  workspaceId: WS,
  purpose: "company_research",
  dataClass,
  model: "bulk" as const,
  messages: [{ role: "user" as const, content: "Summarise this page" }],
  maxTokens: 300,
});

describe("bulk role", () => {
  it("uses free Gemini first and records it at no cost", async () => {
    const { gateway, records, claude } = setup(provider("gemini", { free: true }));
    const result = await gateway.complete(bulk());
    expect(result).toMatchObject({ provider: "gemini", model: "gemini-3.1-flash-lite", costUsd: 0 });
    expect(claude.complete).not.toHaveBeenCalled();
    expect(records).toEqual([expect.objectContaining({ provider: "gemini", status: "ok", costMicroUsd: 0 })]);
    expect(records[0]?.usage.inputTokens).toBe(1000);
  });

  it("charges paid Gemini at its price", async () => {
    const { gateway } = setup(provider("gemini", { free: false }));
    // 1,000 x $0.25/M + 200 x $1.50/M = $0.00055
    expect((await gateway.complete(bulk())).costUsd).toBeCloseTo(0.00055);
  });

  it("sends personal data straight to Claude, never to free Gemini", async () => {
    const gemini = provider("gemini", { free: true });
    const { gateway, records } = setup(gemini);
    const result = await gateway.complete(bulk("personal"));
    expect(result.provider).toBe("anthropic");
    expect(gemini.complete).not.toHaveBeenCalled();
    expect(records).toEqual([expect.objectContaining({ provider: "anthropic", status: "ok" })]);
  });

  it("falls back to Claude when Gemini is out of quota, then skips Gemini for a minute", async () => {
    const gemini = provider("gemini", { free: true, fail: () => new ProviderUnavailable("Gemini returned HTTP 429") });
    const { gateway, records, clock } = setup(gemini);

    expect((await gateway.complete(bulk())).provider).toBe("anthropic");
    expect(records.map((r) => [r.provider, r.status])).toEqual([
      ["gemini", "error"],
      ["anthropic", "ok"],
    ]);

    clock.t = 30_000;
    await gateway.complete(bulk());
    expect(gemini.complete).toHaveBeenCalledTimes(1);

    clock.t = 61_000;
    await gateway.complete(bulk());
    expect(gemini.complete).toHaveBeenCalledTimes(2);
  });

  it("falls back on server errors", async () => {
    const gemini = provider("gemini", { free: true, fail: () => Object.assign(new Error("boom"), { status: 500 }) });
    const { gateway } = setup(gemini);
    expect((await gateway.complete(bulk())).provider).toBe("anthropic");
  });

  it("does not fall back on a bad request: that would fail on every model", async () => {
    const gemini = provider("gemini", {
      free: true,
      fail: () => Object.assign(new Error("bad prompt"), { status: 400 }),
    });
    const { gateway, claude } = setup(gemini);
    await expect(gateway.complete(bulk())).rejects.toBeInstanceOf(ModelCallFailed);
    expect(claude.complete).not.toHaveBeenCalled();
  });

  it("refuses personal data when only a training provider is configured", async () => {
    const records: CallRecord[] = [];
    const gateway = new ModelGateway({
      providers: { gemini: provider("gemini", { free: true }).p },
      store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
      monthlyBudgetUsd: 5,
    });
    await expect(gateway.complete(bulk("personal"))).rejects.toMatchObject({
      reason: "personal_data_to_training_provider",
    });
    expect(records[0]).toMatchObject({ status: "refused" });
  });
});

describe("RateLimiter", () => {
  it("lets calls through up to the limit, then waits for the oldest to age out", async () => {
    let t = 0;
    const sleeps: number[] = [];
    const limiter = new RateLimiter(
      2,
      120_000,
      () => t,
      async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
    );
    expect(await limiter.take()).toBe(true);
    t = 10_000;
    expect(await limiter.take()).toBe(true);
    expect(await limiter.take()).toBe(true);
    expect(sleeps).toEqual([50_000]);
  });

  it("gives up when the wait would be too long", async () => {
    let t = 0;
    const limiter = new RateLimiter(
      1,
      5_000,
      () => t,
      async (ms) => void (t += ms),
    );
    expect(await limiter.take()).toBe(true);
    expect(await limiter.take()).toBe(false);
  });
});
