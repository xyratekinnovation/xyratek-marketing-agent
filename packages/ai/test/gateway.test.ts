import { describe, expect, it, vi } from "vitest";
import {
  costMicroUsd,
  ModelCallFailed,
  ModelCallRefused,
  ModelGateway,
  type CallRecord,
  type CallStore,
  type Provider,
  type ProviderResponse,
} from "../src/index.js";

const WS = "00000000-0000-4000-8000-000000000001";

function memoryStore(spentMicroUsd = 0) {
  const records: CallRecord[] = [];
  const store: CallStore = {
    record: async (r) => void records.push(r),
    monthToDateMicroUsd: async () => spentMicroUsd,
  };
  return { store, records };
}

function fakeProvider(opts: { trainsOnInputs?: boolean; fail?: Error } = {}) {
  const response: ProviderResponse = {
    text: "OK",
    stopReason: "end_turn",
    usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
  };
  const complete = vi.fn(async () => {
    if (opts.fail) throw opts.fail;
    return response;
  });
  const provider: Provider = { name: "anthropic", trainsOnInputs: opts.trainsOnInputs ?? false, complete };
  return { provider, complete };
}

const request = {
  workspaceId: WS,
  purpose: "smoke_test",
  dataClass: "public" as const,
  model: "fast" as const,
  messages: [{ role: "user" as const, content: "Reply with OK" }],
  maxTokens: 10,
};

describe("costMicroUsd", () => {
  it("prices Haiku per million tokens", () => {
    // 1,000 input x $0.10/M + 200 output x $0.50/M = $0.0002
    expect(
      costMicroUsd("claude-haiku-5-5", {
        inputTokens: 1000,
        outputTokens: 200,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBe(200);
  });

  it("uses the long-prompt price above 100k prompt tokens", () => {
    // 150,000 x $0.50/M + 1,000 x $2.50/M = $0.0775
    expect(
      costMicroUsd("claude-haiku-5-5", {
        inputTokens: 150_000,
        outputTokens: 1000,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBe(77_500);
  });

  it("rounds up, so a tiny call is never free", () => {
    expect(
      costMicroUsd("claude-haiku-5-5", { inputTokens: 3, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    ).toBe(1);
  });

  it("refuses unknown models", () => {
    expect(() =>
      costMicroUsd("gpt-x", { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    ).toThrow();
  });
});

describe("ModelGateway", () => {
  it("calls the provider and records tokens and cost", async () => {
    const { store, records } = memoryStore();
    const { provider, complete } = fakeProvider();
    const gateway = new ModelGateway({ providers: { anthropic: provider }, store, monthlyBudgetUsd: 5 });

    const result = await gateway.complete({ ...request, jobId: "job-1" });

    expect(result.text).toBe("OK");
    expect(result.model).toBe("claude-haiku-5-5");
    expect(result.costUsd).toBeCloseTo(0.0002);
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ model: "claude-haiku-5-5", maxTokens: 10 }));
    expect(records).toEqual([
      expect.objectContaining({
        status: "ok",
        costMicroUsd: 200,
        model: "claude-haiku-5-5",
        jobId: "job-1",
        purpose: "smoke_test",
      }),
    ]);
  });

  it("never sends personal data to a provider that trains on inputs", async () => {
    const { store, records } = memoryStore();
    const { provider, complete } = fakeProvider({ trainsOnInputs: true });
    const gateway = new ModelGateway({ providers: { anthropic: provider }, store, monthlyBudgetUsd: 5 });

    await expect(gateway.complete({ ...request, dataClass: "personal" })).rejects.toMatchObject({
      name: "ModelCallRefused",
      reason: "personal_data_to_training_provider",
    });
    expect(complete).not.toHaveBeenCalled();
    expect(records).toEqual([expect.objectContaining({ status: "refused", costMicroUsd: 0 })]);
  });

  it("allows public data on a provider that trains on inputs", async () => {
    const { store } = memoryStore();
    const { provider } = fakeProvider({ trainsOnInputs: true });
    const gateway = new ModelGateway({ providers: { anthropic: provider }, store, monthlyBudgetUsd: 5 });
    await expect(gateway.complete(request)).resolves.toMatchObject({ text: "OK" });
  });

  it("refuses calls once the monthly budget is spent", async () => {
    const { store, records } = memoryStore(5_000_000);
    const { provider, complete } = fakeProvider();
    const gateway = new ModelGateway({ providers: { anthropic: provider }, store, monthlyBudgetUsd: 5 });

    const refusal = gateway.complete(request);
    await expect(refusal).rejects.toBeInstanceOf(ModelCallRefused);
    await expect(refusal).rejects.toMatchObject({ reason: "budget_exceeded" });
    expect(complete).not.toHaveBeenCalled();
    expect(records[0]).toMatchObject({ status: "refused", error: "budget_exceeded" });
  });

  it("refuses when the provider is not configured", async () => {
    const { store } = memoryStore();
    const gateway = new ModelGateway({ providers: {}, store, monthlyBudgetUsd: 5 });
    await expect(gateway.complete(request)).rejects.toMatchObject({ reason: "provider_not_configured" });
  });

  it("records provider failures without the prompt", async () => {
    const { store, records } = memoryStore();
    const failure = Object.assign(new Error("overloaded"), { name: "APIError", status: 529 });
    const { provider } = fakeProvider({ fail: failure });
    const gateway = new ModelGateway({ providers: { anthropic: provider }, store, monthlyBudgetUsd: 5 });

    await expect(gateway.complete(request)).rejects.toBeInstanceOf(ModelCallFailed);
    expect(records[0]).toMatchObject({ status: "error", error: "APIError (HTTP 529): overloaded", costMicroUsd: 0 });
    expect(records[0]?.error).not.toContain("Reply with OK");
  });
});
