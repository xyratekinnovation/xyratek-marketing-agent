import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import type { JobTypes } from "../queues.js";

type Smoke = JobTypes["model-smoke-test"];

/**
 * Proves the whole path works: queue, worker, model gateway, Claude, cost record and trace.
 * Uses a tiny prompt: free on Gemini, a fraction of a cent on Claude. A role whose providers have
 * no API key is reported as skipped.
 */
export async function modelSmokeTest(
  gateway: ModelGateway,
  data: Smoke["data"],
  jobId?: string,
): Promise<Smoke["result"]> {
  const call = gateway.complete({
    workspaceId: data.workspaceId,
    purpose: "smoke_test",
    dataClass: "public",
    model: data.role ?? "fast",
    system: "You are a health check. Answer with exactly one word.",
    messages: [{ role: "user", content: "Reply with OK." }],
    maxTokens: 10,
    jobId,
  });
  let result: Awaited<typeof call>;
  try {
    result = await call;
  } catch (err) {
    // A role with no API key is not a failure of the path, just nothing to test yet.
    if (err instanceof ModelCallRefused && err.reason === "provider_not_configured") {
      return { skipped: true, reason: err.message };
    }
    throw err;
  }
  return {
    skipped: false,
    text: result.text.trim(),
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
    traceId: result.traceId,
  };
}
