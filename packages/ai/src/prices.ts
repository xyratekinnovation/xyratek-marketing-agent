// Model prices in US dollars per million tokens. Claude: https://platform.claude.com/docs/en/about-claude/pricing
// and update PRICES_CHECKED when prices change. Unknown models cost nothing here but the gateway refuses them,
// so every model in use has a price.
export const PRICES_CHECKED = "2026-12-17";

export interface ModelPrice {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  /** Some models charge more when a prompt is longer than this many input tokens. */
  longPrompt?: { aboveTokens: number; input: number; output: number; cacheWrite: number; cacheRead: number };
}

export const PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    longPrompt: { aboveTokens: 100_000, input: 0.5, output: 2.5, cacheWrite: 0.625, cacheRead: 0.05 },
  },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  // Paid-tier price; on the free tier (GEMINI_TIER=free) calls are recorded at $0.
  // Check https://ai.google.dev/gemini-api/docs/pricing
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5, cacheWrite: 0.25, cacheRead: 0.025 },
};

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Cost of one call in millionths of a dollar (rounded up, so small calls never count as free). */
export function costMicroUsd(model: string, usage: Usage): number {
  const price = PRICES[model];
  if (!price) throw new Error(`No price for model "${model}"; add it to PRICES`);
  const promptTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const p = price.longPrompt && promptTokens > price.longPrompt.aboveTokens ? price.longPrompt : price;
  // Price per million tokens x tokens = millionths of a dollar.
  const micro =
    usage.inputTokens * p.input +
    usage.outputTokens * p.output +
    usage.cacheWriteTokens * p.cacheWrite +
    usage.cacheReadTokens * p.cacheRead;
  return Math.ceil(micro);
}
