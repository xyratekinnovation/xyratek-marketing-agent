import { AnthropicProvider, DbCallStore, GeminiProvider, ModelGateway, type Tracer } from "@xyratek/ai";
import { type Database } from "@xyratek/db";
import { Redis } from "ioredis";
import { env } from "./env.js";

/** A Valkey connection for BullMQ. Workers need maxRetriesPerRequest: null so blocking calls wait instead of failing. */
export function redis() {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}

export function createGateway(db: Database, tracer: Tracer) {
  return new ModelGateway({
    providers: {
      anthropic: env.ANTHROPIC_API_KEY ? new AnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY }) : undefined,
      gemini: env.GEMINI_API_KEY
        ? new GeminiProvider({
            apiKey: env.GEMINI_API_KEY,
            tier: env.GEMINI_TIER,
            maxRequestsPerMinute: env.GEMINI_MAX_RPM,
          })
        : undefined,
    },
    store: new DbCallStore(db),
    tracer,
    monthlyBudgetUsd: env.MODEL_MONTHLY_BUDGET_USD,
  });
}
