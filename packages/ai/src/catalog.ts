// Which model plays each role, and how to describe each model to people. No Node imports, so the
// dashboard can show exactly what the gateway uses (import from "@xyratek/ai/catalog").
import { PRICES } from "./prices.js";
import type { ModelRole, ProviderName } from "./types.js";

export type { ModelRole };

export interface ModelChoice {
  provider: ProviderName;
  model: string;
}

/**
 * Which models play each role, in order of preference. The gateway uses the first one that is
 * configured, allowed for the call's data class, and available; then falls back to the next.
 * Change a model here and every caller, and every page that describes it, follows.
 */
export const MODELS: Record<ModelRole, ModelChoice[]> = {
  // Free Gemini for public bulk work; Claude Haiku when Gemini is out of quota, down, not configured,
  // or the call holds personal data.
  bulk: [
    { provider: "gemini", model: "gemini-3.1-flash-lite" },
    { provider: "anthropic", model: "claude-haiku-5-5" },
  ],
  fast: [{ provider: "anthropic", model: "claude-haiku-5-5" }],
  smart: [{ provider: "anthropic", model: "claude-sonnet-5-5" }],
  best: [{ provider: "anthropic", model: "claude-opus-5-5" }],
};

export interface ModelInfo {
  /** As people say it, e.g. "Claude Haiku 5.5". */
  name: string;
  maker: string;
  /** May receive names, emails and phone numbers (its terms do not use inputs for training). */
  personalDataAllowed: boolean;
  /** One line for the dashboard. */
  note: string;
}

export const MODEL_INFO: Record<string, ModelInfo> = {
  "gemini-3.1-flash-lite": {
    name: "Gemini 3.1 Flash-Lite",
    maker: "Google",
    personalDataAllowed: false,
    note: "Free tier. Google may use what it reads to improve its products, so it only ever sees public text.",
  },
  "claude-haiku-5-5": {
    name: "Claude Haiku 5.5",
    maker: "Anthropic",
    personalDataAllowed: true,
    note: "Low-cost paid model. Does not train on what it reads, so it may see names and job titles.",
  },
  "claude-sonnet-5-5": {
    name: "Claude Sonnet 5.5",
    maker: "Anthropic",
    personalDataAllowed: true,
    note: "Higher-quality paid model. Planned for first emails once revenue allows; not used yet.",
  },
  "claude-opus-5-5": {
    name: "Claude Opus 5.5",
    maker: "Anthropic",
    personalDataAllowed: true,
    note: "Most capable and most expensive; used rarely.",
  },
};

/** The models a role uses, first choice first, with their descriptions and prices (US$ per million tokens). */
export function describeRole(role: ModelRole) {
  return MODELS[role].map(({ model }) => ({
    model,
    ...(MODEL_INFO[model] ?? { name: model, maker: "", personalDataAllowed: false, note: "" }),
    price: PRICES[model] ? { input: PRICES[model].input, output: PRICES[model].output } : null,
  }));
}
