import { LangfuseSpanProcessor } from "@langfuse/otel";
import { setLangfuseTracerProvider } from "@langfuse/tracing";
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { langfuseTracer, noTracer, type Tracer } from "@xyratek/ai";
import { env } from "./env.js";

/**
 * Starts Langfuse tracing when both keys are set. Returns the tracer for the model gateway and a
 * shutdown function that sends any spans still waiting.
 */
export function startTracing(): { tracer: Tracer; enabled: boolean; shutdown: () => Promise<void> } {
  if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) {
    return { tracer: noTracer, enabled: false, shutdown: async () => {} };
  }
  const processor = new LangfuseSpanProcessor({
    publicKey: env.LANGFUSE_PUBLIC_KEY,
    secretKey: env.LANGFUSE_SECRET_KEY,
    baseUrl: env.LANGFUSE_BASE_URL,
    environment: env.NODE_ENV,
    // Media in prompts is not uploaded separately; we send text only.
    mediaUploadEnabled: false,
  });
  const provider = new BasicTracerProvider({ spanProcessors: [processor] });
  setLangfuseTracerProvider(provider);
  return { tracer: langfuseTracer, enabled: true, shutdown: () => provider.shutdown() };
}
