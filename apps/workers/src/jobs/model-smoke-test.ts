import type { ModelGateway } from "@xyratek/ai";
import type { JobTypes } from "../queues.js";

type Smoke = JobTypes["model-smoke-test"];

/**
 * Proves the whole path works: queue, worker, model gateway, Claude, cost record and trace.
 * Uses the fast model with a tiny prompt; costs a fraction of a cent.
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
    model: "fast",
    system: "You are a health check. Answer with exactly one word.",
    messages: [{ role: "user", content: "Reply with OK." }],
    maxTokens: 10,
    jobId,
  });
  return { text: result.text.trim(), model: result.model, costUsd: result.costUsd, traceId: result.traceId };
}
