import { ModelCallFailed, ModelCallRefused } from "./errors.js";
import { costMicroUsd, PRICES, type Usage } from "./prices.js";
import { noTracer, type Tracer } from "./tracing.js";
import type {
  CallRecord,
  CallStore,
  CompletionRequest,
  CompletionResult,
  ModelRole,
  Provider,
  ProviderName,
} from "./types.js";

/** Which model plays each role. Change a model here and every caller follows. */
export const MODELS: Record<ModelRole, { provider: ProviderName; model: string }> = {
  fast: { provider: "anthropic", model: "claude-haiku-5-5" },
  smart: { provider: "anthropic", model: "claude-sonnet-5-5" },
  best: { provider: "anthropic", model: "claude-opus-5-5" },
};

const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

export interface GatewayOptions {
  providers: Partial<Record<ProviderName, Provider>>;
  store: CallStore;
  tracer?: Tracer;
  /** Monthly spend limit per workspace, in US dollars. Calls are refused once it is reached. */
  monthlyBudgetUsd: number;
  /** Overrides MODELS, for tests. */
  models?: Partial<typeof MODELS>;
}

/**
 * The only way the platform calls an AI model. For every call it:
 * 1. refuses personal data for providers that train on inputs (AGENTS.md rule 4);
 * 2. refuses the call when the workspace has spent its monthly budget;
 * 3. records tokens and cost in model_calls, also for failed and refused calls;
 * 4. traces the call (Langfuse) when tracing is on.
 */
export class ModelGateway {
  private readonly tracer: Tracer;
  private readonly models: typeof MODELS;

  constructor(private readonly options: GatewayOptions) {
    this.tracer = options.tracer ?? noTracer;
    this.models = { ...MODELS, ...options.models };
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const { provider: providerName, model } = this.models[request.model];
    const base = {
      workspaceId: request.workspaceId,
      purpose: request.purpose,
      agent: request.agent,
      provider: providerName,
      model,
      dataClass: request.dataClass,
      jobId: request.jobId,
    } satisfies Partial<CallRecord>;

    const refuse = async (reason: ModelCallRefused["reason"], message: string): Promise<never> => {
      await this.options.store.record({ ...base, status: "refused", usage: NO_USAGE, costMicroUsd: 0, error: reason });
      throw new ModelCallRefused(reason, message);
    };

    const provider = this.options.providers[providerName];
    if (!provider)
      return refuse("provider_not_configured", `No ${providerName} provider is configured (missing API key?)`);
    if (!PRICES[model]) return refuse("unknown_model", `Model "${model}" has no price; add it to PRICES first`);
    if (request.dataClass === "personal" && provider.trainsOnInputs) {
      return refuse(
        "personal_data_to_training_provider",
        `${providerName} may train on inputs, so it cannot receive personal data`,
      );
    }
    const spent = await this.options.store.monthToDateMicroUsd(request.workspaceId);
    if (spent >= this.options.monthlyBudgetUsd * 1_000_000) {
      return refuse(
        "budget_exceeded",
        `This workspace has spent $${(spent / 1_000_000).toFixed(2)} of its $${this.options.monthlyBudgetUsd} monthly model budget`,
      );
    }

    const trace = this.tracer.start({
      name: request.purpose,
      model,
      dataClass: request.dataClass,
      input: { system: request.system, messages: request.messages },
      metadata: { workspaceId: request.workspaceId, agent: request.agent, jobId: request.jobId },
    });
    const started = performance.now();
    try {
      const response = await provider.complete({
        model,
        system: request.system,
        messages: request.messages,
        maxTokens: request.maxTokens,
      });
      const cost = costMicroUsd(model, response.usage);
      const latencyMs = Math.round(performance.now() - started);
      trace.finish({
        output: response.text,
        usage: response.usage,
        costUsd: cost / 1_000_000,
        stopReason: response.stopReason,
      });
      await this.options.store.record({
        ...base,
        status: "ok",
        usage: response.usage,
        costMicroUsd: cost,
        latencyMs,
        traceId: trace.traceId,
      });
      return {
        text: response.text,
        model,
        usage: response.usage,
        costUsd: cost / 1_000_000,
        stopReason: response.stopReason,
        traceId: trace.traceId,
      };
    } catch (err) {
      const reason = describeError(err);
      trace.fail(reason);
      await this.options.store.record({
        ...base,
        status: "error",
        usage: NO_USAGE,
        costMicroUsd: 0,
        latencyMs: Math.round(performance.now() - started),
        error: reason,
        traceId: trace.traceId,
      });
      throw new ModelCallFailed(`${providerName} call failed: ${reason}`, { cause: err });
    }
  }
}

/** A short, prompt-free description of a provider error, safe to store. */
function describeError(err: unknown) {
  if (!(err instanceof Error)) return "unknown error";
  const status = (err as { status?: unknown }).status;
  return `${err.name}${typeof status === "number" ? ` (HTTP ${status})` : ""}: ${err.message}`.slice(0, 300);
}
