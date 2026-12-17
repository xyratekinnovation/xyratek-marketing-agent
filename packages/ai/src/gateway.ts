import { ModelCallFailed, ModelCallRefused, ProviderUnavailable } from "./errors.js";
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

export interface ModelChoice {
  provider: ProviderName;
  model: string;
}

/**
 * Which models play each role, in order of preference. The gateway uses the first one that is
 * configured, allowed for the call's data class, and available; then falls back to the next.
 * Change a model here and every caller follows.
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

const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** After a provider says it is busy or out of quota, skip it for this long. */
const COOLDOWN_MS = 60_000;

export interface GatewayOptions {
  providers: Partial<Record<ProviderName, Provider>>;
  store: CallStore;
  tracer?: Tracer;
  /** Monthly spend limit per workspace, in US dollars. Calls are refused once it is reached. */
  monthlyBudgetUsd: number;
  /** Overrides MODELS, for tests. */
  models?: Partial<typeof MODELS>;
  /** Clock, for tests. */
  now?: () => number;
}

/**
 * The only way the platform calls an AI model. For every call it:
 * 1. never sends personal data to a provider that may train on inputs (AGENTS.md rule 4);
 * 2. refuses the call when the workspace has spent its monthly budget;
 * 3. picks the first suitable model for the role, falling back when one is busy or out of quota;
 * 4. records tokens and cost in model_calls, also for failed and refused calls;
 * 5. traces the call (Langfuse) when tracing is on.
 */
export class ModelGateway {
  private readonly tracer: Tracer;
  private readonly models: typeof MODELS;
  private readonly now: () => number;
  private readonly coolingUntil = new Map<ProviderName, number>();

  constructor(private readonly options: GatewayOptions) {
    this.tracer = options.tracer ?? noTracer;
    this.models = { ...MODELS, ...options.models };
    this.now = options.now ?? Date.now;
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const choices = this.models[request.model];
    const record = (choice: ModelChoice, call: Omit<CallRecord, keyof ReturnType<typeof baseOf>>) =>
      this.options.store.record({ ...baseOf(request, choice), ...call });

    // Work out which models may take this call, and why the others may not.
    const usable: { choice: ModelChoice; provider: Provider }[] = [];
    let refusal: { reason: ModelCallRefused["reason"]; message: string } | undefined;
    for (const choice of choices) {
      const provider = this.options.providers[choice.provider];
      if (!provider) {
        refusal ??= {
          reason: "provider_not_configured",
          message: `No ${choice.provider} provider is configured (missing API key?)`,
        };
      } else if (!PRICES[choice.model]) {
        refusal ??= {
          reason: "unknown_model",
          message: `Model "${choice.model}" has no price; add it to PRICES first`,
        };
      } else if (request.dataClass === "personal" && provider.trainsOnInputs) {
        refusal = {
          reason: "personal_data_to_training_provider",
          message: `${choice.provider} may train on inputs, so it cannot receive personal data`,
        };
      } else {
        usable.push({ choice, provider });
      }
    }
    const first = choices[0]!;
    if (usable.length === 0) {
      const r = refusal ?? {
        reason: "provider_not_configured" as const,
        message: "No model is configured for this role",
      };
      await record(first, { status: "refused", usage: NO_USAGE, costMicroUsd: 0, error: r.reason });
      throw new ModelCallRefused(r.reason, r.message);
    }

    const spent = await this.options.store.monthToDateMicroUsd(request.workspaceId);
    if (spent >= this.options.monthlyBudgetUsd * 1_000_000) {
      await record(usable[0]!.choice, {
        status: "refused",
        usage: NO_USAGE,
        costMicroUsd: 0,
        error: "budget_exceeded",
      });
      throw new ModelCallRefused(
        "budget_exceeded",
        `This workspace has spent $${(spent / 1_000_000).toFixed(2)} of its $${this.options.monthlyBudgetUsd} monthly model budget`,
      );
    }

    // Prefer providers that are not cooling down; if all are, try them anyway rather than fail.
    const ready = usable.filter(({ choice }) => (this.coolingUntil.get(choice.provider) ?? 0) <= this.now());
    const order = ready.length > 0 ? ready : usable;

    for (let i = 0; i < order.length; i++) {
      const { choice, provider } = order[i]!;
      const isLast = i === order.length - 1;
      const trace = this.tracer.start({
        name: request.purpose,
        model: choice.model,
        dataClass: request.dataClass,
        input: { system: request.system, messages: request.messages },
        metadata: {
          workspaceId: request.workspaceId,
          agent: request.agent,
          jobId: request.jobId,
          provider: choice.provider,
        },
      });
      const started = performance.now();
      try {
        const response = await provider.complete({
          model: choice.model,
          system: request.system,
          messages: request.messages,
          maxTokens: request.maxTokens,
        });
        const cost = provider.free ? 0 : costMicroUsd(choice.model, response.usage);
        trace.finish({
          output: response.text,
          usage: response.usage,
          costUsd: cost / 1_000_000,
          stopReason: response.stopReason,
        });
        await record(choice, {
          status: "ok",
          usage: response.usage,
          costMicroUsd: cost,
          latencyMs: Math.round(performance.now() - started),
          traceId: trace.traceId,
        });
        return {
          text: response.text,
          provider: choice.provider,
          model: choice.model,
          usage: response.usage,
          costUsd: cost / 1_000_000,
          stopReason: response.stopReason,
          traceId: trace.traceId,
        };
      } catch (err) {
        const reason = describeError(err);
        trace.fail(reason);
        await record(choice, {
          status: "error",
          usage: NO_USAGE,
          costMicroUsd: 0,
          latencyMs: Math.round(performance.now() - started),
          error: reason,
          traceId: trace.traceId,
        });
        const transient = isTransient(err);
        if (transient) this.coolingUntil.set(choice.provider, this.now() + COOLDOWN_MS);
        if (!transient || isLast) {
          throw new ModelCallFailed(`${choice.provider} call failed: ${reason}`, { cause: err });
        }
        // Busy or out of quota: try the next model for this role.
      }
    }
    // Unreachable: the loop either returns or throws on its last model.
    throw new ModelCallFailed("No model answered");
  }
}

function baseOf(request: CompletionRequest, choice: ModelChoice) {
  return {
    workspaceId: request.workspaceId,
    purpose: request.purpose,
    agent: request.agent,
    provider: choice.provider,
    model: choice.model,
    dataClass: request.dataClass,
    jobId: request.jobId,
  };
}

/** Busy, rate-limited, out of quota or a server error: worth trying another model. */
function isTransient(err: unknown) {
  if (err instanceof ProviderUnavailable) return true;
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && (status === 429 || status >= 500);
}

/** A short, prompt-free description of a provider error, safe to store. */
function describeError(err: unknown) {
  if (!(err instanceof Error)) return "unknown error";
  const status = (err as { status?: unknown }).status;
  return `${err.name}${typeof status === "number" ? ` (HTTP ${status})` : ""}: ${err.message}`.slice(0, 300);
}
