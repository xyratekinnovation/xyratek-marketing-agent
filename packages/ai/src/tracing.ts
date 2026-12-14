import { startObservation } from "@langfuse/tracing";
import type { DataClass } from "./types.js";
import type { Usage } from "./prices.js";

/** What the gateway reports about a call to the tracing backend. */
export interface GenerationTrace {
  traceId?: string;
  finish(result: { output?: string; usage: Usage; costUsd: number; stopReason: string | null }): void;
  fail(message: string): void;
}

export interface Tracer {
  start(details: {
    name: string;
    model: string;
    dataClass: DataClass;
    input: unknown;
    metadata: Record<string, unknown>;
  }): GenerationTrace;
}

/** Tracing turned off: nothing is sent anywhere. */
export const noTracer: Tracer = {
  start: () => ({ finish: () => {}, fail: () => {} }),
};

/**
 * Sends each call to Langfuse as a generation. The OpenTelemetry SDK with Langfuse's span processor
 * must be started first (apps/workers/src/instrumentation.ts); without it, spans go nowhere.
 * Prompts and outputs of personal-data calls are never sent: only model, usage and cost.
 */
export const langfuseTracer: Tracer = {
  start({ name, model, dataClass, input, metadata }) {
    const personal = dataClass === "personal";
    const generation = startObservation(
      name,
      { model, input: personal ? "[personal data not traced]" : input, metadata: { ...metadata, dataClass } },
      { asType: "generation" },
    );
    return {
      traceId: generation.traceId,
      finish({ output, usage, costUsd, stopReason }) {
        generation
          .update({
            output: personal ? "[personal data not traced]" : output,
            usageDetails: {
              input: usage.inputTokens,
              output: usage.outputTokens,
              cache_read_input_tokens: usage.cacheReadTokens,
              cache_creation_input_tokens: usage.cacheWriteTokens,
            },
            costDetails: { total: costUsd },
            metadata: { stopReason },
          })
          .end();
      },
      fail(message) {
        generation.update({ level: "ERROR", statusMessage: message }).end();
      },
    };
  },
};
