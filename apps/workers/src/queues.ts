// Queue and job names, and what each job carries. The API will import these when it starts enqueueing (Phase 1).
import type { DefaultJobOptions } from "bullmq";

/** Keys in Valkey start with this, so other apps on the same server never collide with ours. */
export const QUEUE_PREFIX = "xyratek";

export const QUEUES = {
  /** Housekeeping and checks. */
  system: "system",
  /** Reading brands' public websites (apps/workers/src/crawler). */
  crawl: "crawl",
  /** Agents working on public data: research, scoring, the campaign strategist and drafting. */
  agents: "agents",
  /** Sending approved emails through each connected mailbox, one at a time, and reading what comes back. */
  sending: "sending",
} as const;

export interface JobTypes {
  "model-smoke-test": {
    /** role defaults to "fast" (Claude Haiku); "bulk" tries free Gemini first. */
    data: { workspaceId: string; role?: "bulk" | "fast" };
    result:
      | { skipped: false; text: string; provider: string; model: string; costUsd: number; traceId?: string }
      /** No provider for the role has an API key: nothing to test yet. */
      | { skipped: true; reason: string };
  };
  "crawl-company": {
    data: { workspaceId: string; companyId: string };
    result:
      | { skipped: false; status: "ok" | "blocked_by_robots" | "unreachable" | "error"; signals: number }
      | { skipped: true; reason: string };
  };
  /** Runs every few minutes and queues brands that are due a crawl. */
  "crawl-sweep": {
    data: Record<string, never>;
    result: { queued: number };
  };
  "research-company": {
    data: { workspaceId: string; companyId: string };
    result:
      | { skipped: false; status: "ok" | "no_pages" | "refused" | "error"; findings: number }
      | { skipped: true; reason: string };
  };
  "score-company": {
    data: { workspaceId: string; companyId: string };
    result:
      | {
          skipped: false;
          tier: "A" | "B" | "C";
          best: "configurator" | "site3d" | "automation";
          score: number;
          version: string;
        }
      | { skipped: true; reason: string };
  };
  /** Runs every 10 minutes and queues brands whose scores are out of date. */
  "score-sweep": {
    data: Record<string, never>;
    result: { queued: number };
  };
  /** The strategist: suggests a sequence, angles and warnings for a draft campaign. */
  "plan-campaign": {
    data: { workspaceId: string; campaignId: string };
    result: { skipped: false; brands: number; ai: boolean } | { skipped: true; reason: string };
  };
  /** The drafting agent: writes one email for one brand in a campaign. */
  "draft-message": {
    data: { workspaceId: string; campaignLeadId: string; step: number };
    result: { skipped: false; status: "drafted" | "skipped"; ai: boolean } | { skipped: true; reason: string };
  };
  /** Runs every 2 minutes and queues the next first emails to write. */
  "draft-sweep": {
    data: Record<string, never>;
    result: { queued: number };
  };
  /** Runs every 5 minutes: reads replies, bounces and opt-outs in the threads we started. */
  "inbox-sweep": {
    data: Record<string, never>;
    result: { reply: number; auto_reply: number; bounce: number; opt_out: number };
  };
  /** Runs every minute: sends at most one approved email per mailbox that passes the compliance gate. */
  "send-sweep": {
    data: Record<string, never>;
    result: { sent: number; checked: number };
  };
  /** Runs every minute and queues campaigns whose plan was asked for. */
  "plan-sweep": {
    data: Record<string, never>;
    result: { queued: number };
  };
  /** Runs every 10 minutes and queues brands due research. */
  "research-sweep": {
    data: Record<string, never>;
    result: { queued: number };
  };
}

export type JobName = keyof JobTypes;

export const DEFAULT_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5_000 },
  // Keep finished jobs long enough to look into, then let them go.
  removeOnComplete: { age: 7 * 24 * 3600, count: 1000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};
