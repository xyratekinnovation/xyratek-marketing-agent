import type { Usage } from "./prices.js";

/**
 * What a call contains. "personal" means names, emails, phone numbers or anything else about a person.
 * Personal data only goes to providers that do not train on inputs (AGENTS.md rule 4).
 */
export type DataClass = "public" | "personal";

export type ProviderName = "anthropic" | "gemini";

/**
 * Roles rather than model names, so swapping a model is a one-line change in MODELS.
 * - bulk: high-volume work on public data (research, extraction, scoring, content drafts). Free Gemini first.
 * - fast: cheap paid model, safe for personal data (replies, classification).
 * - smart / best: higher quality for outreach drafts and hard reasoning.
 */
export type ModelRole = "bulk" | "fast" | "smart" | "best";

export interface Message {
  role: "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  workspaceId: string;
  /** What the call is for, e.g. "smoke_test" or "company_research". Recorded with the cost. */
  purpose: string;
  /** The agent making the call, if any. */
  agent?: string;
  dataClass: DataClass;
  model: ModelRole;
  system?: string;
  messages: Message[];
  maxTokens: number;
  /** BullMQ job id, when the call runs in a worker. */
  jobId?: string;
}

export interface ProviderRequest {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens: number;
}

export interface ProviderResponse {
  text: string;
  usage: Usage;
  stopReason: string | null;
}

export interface Provider {
  name: ProviderName;
  /** True when the provider's terms let it use inputs for training (for example free tiers). */
  trainsOnInputs: boolean;
  /** True on a free tier: calls cost nothing, so they are recorded with zero cost. */
  free?: boolean;
  complete(request: ProviderRequest): Promise<ProviderResponse>;
}

export interface CompletionResult {
  text: string;
  provider: ProviderName;
  model: string;
  usage: Usage;
  costUsd: number;
  stopReason: string | null;
  traceId?: string;
}

/** A record of one call, as stored in model_calls. */
export interface CallRecord {
  workspaceId: string;
  purpose: string;
  agent?: string;
  provider: ProviderName;
  model: string;
  dataClass: DataClass;
  status: "ok" | "error" | "refused";
  usage: Usage;
  costMicroUsd: number;
  latencyMs?: number;
  error?: string;
  traceId?: string;
  jobId?: string;
}

/** Where call records go, and where the month's spend comes from. */
export interface CallStore {
  record(call: CallRecord): Promise<void>;
  /** Spend in millionths of a dollar since the start of the current calendar month (UTC). */
  monthToDateMicroUsd(workspaceId: string): Promise<number>;
}
