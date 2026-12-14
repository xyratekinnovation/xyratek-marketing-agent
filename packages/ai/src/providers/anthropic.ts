import Anthropic from "@anthropic-ai/sdk";
import type { Provider, ProviderRequest, ProviderResponse } from "../types.js";

/**
 * Claude through the paid API. Anthropic's commercial terms do not use API inputs for training,
 * so personal data may go here.
 */
export class AnthropicProvider implements Provider {
  readonly name = "anthropic" as const;
  readonly trainsOnInputs = false;
  private readonly client: Anthropic;

  /** `baseURL` is for tests against a local stand-in; leave it unset to use Anthropic's API. */
  constructor(options: { apiKey: string; maxRetries?: number; timeoutMs?: number; baseURL?: string }) {
    this.client = new Anthropic({
      apiKey: options.apiKey,
      maxRetries: options.maxRetries ?? 2,
      timeout: options.timeoutMs ?? 60_000,
      baseURL: options.baseURL,
    });
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const response = await this.client.messages.create({
      model: request.model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: request.messages,
    });
    const text = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    return {
      text,
      stopReason: response.stop_reason,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }
}
