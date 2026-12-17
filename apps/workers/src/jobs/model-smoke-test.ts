import type { ModelGateway } from "@xyratek/ai";
import type { JobTypes } from "../queues.js";

type Smoke = JobTypes["model-smoke-test"];

/**
 * Proves the whole path works: queue, worker, model gateway, Claude, cost record and trace.
 * Uses a tiny prompt: free on Gemini, a fraction of a cent on Claude.
 */
export async function modelSmokeTest(
  gateway: ModelGateway,
  data: Smoke["data"],
  jobId?: string,
): Promise<Smoke["result"]> {
  const result = await gateway.complete({
    workspaceId: data.workspaceId,
    purpose: "smoke_test",
    dataClass: "public",
    model: data.role ?? "fast",
    system: "You are a health check. Answer with exactly one word.",
    messages: [{ role: "user", content: "Reply with OK." }],
    maxTokens: 10,
    jobId,
  });
  return {
    text: result.text.trim(),
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
    traceId: result.traceId,
  };
}
