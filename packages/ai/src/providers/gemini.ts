import { ApiError, GoogleGenAI } from "@google/genai";
import { ProviderUnavailable } from "../errors.js";
import { RateLimiter } from "../rate-limiter.js";
import type { Provider, ProviderRequest, ProviderResponse } from "../types.js";

export interface GeminiOptions {
  apiKey: string;
  /**
   * "free": no cost, but Google may use inputs to improve its products and people may review them,
   * so the gateway never sends personal data. "paid": billed, not used for training.
   */
  tier: "free" | "paid";
  /** Requests per minute to stay under. Free-tier limits are low; check yours in Google AI Studio. */
  maxRequestsPerMinute: number;
  timeoutMs?: number;
  /** For tests against a local stand-in; leave unset to use Google's API. */
  baseUrl?: string;
}

/** Google Gemini through the Gemini API (AI Studio key). */
export class GeminiProvider implements Provider {
  readonly name = "gemini" as const;
  readonly trainsOnInputs: boolean;
  readonly free: boolean;
  private readonly client: GoogleGenAI;
  private readonly limiter: RateLimiter;

  constructor(options: GeminiOptions) {
    this.free = options.tier === "free";
    this.trainsOnInputs = this.free;
    this.limiter = new RateLimiter(options.maxRequestsPerMinute);
    this.client = new GoogleGenAI({
      apiKey: options.apiKey,
      httpOptions: { timeout: options.timeoutMs ?? 60_000, baseUrl: options.baseUrl },
    });
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    if (!(await this.limiter.take())) {
      throw new ProviderUnavailable("Gemini requests-per-minute limit reached");
    }
    try {
      const response = await this.client.models.generateContent({
        model: request.model,
        contents: request.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        config: { systemInstruction: request.system, maxOutputTokens: request.maxTokens },
      });
      const usage = response.usageMetadata ?? {};
      const cached = usage.cachedContentTokenCount ?? 0;
      return {
        text: response.text ?? "",
        stopReason: response.candidates?.[0]?.finishReason ?? null,
        usage: {
          inputTokens: Math.max(0, (usage.promptTokenCount ?? 0) - cached),
          // Thinking tokens are billed as output.
          outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
          cacheReadTokens: cached,
          cacheWriteTokens: 0,
        },
      };
    } catch (err) {
      // Quota and overload errors: let the gateway try the next model.
      if (err instanceof ApiError && (err.status === 429 || err.status === 503)) {
        throw new ProviderUnavailable(`Gemini returned HTTP ${err.status}`);
      }
      throw err;
    }
  }
}
