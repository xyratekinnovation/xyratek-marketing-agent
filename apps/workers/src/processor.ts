import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import type { Database } from "@xyratek/db";
import { type Job, type Queue, UnrecoverableError } from "bullmq";
import type { Fetcher } from "./crawler/fetch.js";
import { crawlCompany } from "./jobs/crawl-company.js";
import { crawlSweep } from "./jobs/crawl-sweep.js";
import { researchCompany } from "./jobs/research-company.js";
import { researchSweep } from "./jobs/research-sweep.js";
import { scoreCompany } from "./jobs/score-company.js";
import { scoreSweep } from "./jobs/score-sweep.js";
import { modelSmokeTest } from "./jobs/model-smoke-test.js";
import { draftMessage } from "./jobs/draft-message.js";
import { draftSweep } from "./jobs/draft-sweep.js";
import { planCampaign } from "./jobs/plan-campaign.js";
import { sendSweep, type SendOptions } from "./jobs/send-sweep.js";
import { inboxSweep } from "./jobs/inbox-sweep.js";
import type { MailReader, MailTransport } from "./sending/gmail.js";
import { planSweep } from "./jobs/plan-sweep.js";
import type { JobName, JobTypes } from "./queues.js";

/** Runs a job of the system queue. Refused model calls are not retried: retrying cannot change the answer. */
export function systemProcessor(gateway: ModelGateway) {
  return async (job: Job) => {
    try {
      switch (job.name as JobName) {
        case "model-smoke-test":
          return await modelSmokeTest(gateway, job.data as JobTypes["model-smoke-test"]["data"], job.id);
        default:
          throw new UnrecoverableError(`Unknown job "${job.name}" on the system queue`);
      }
    } catch (err) {
      if (err instanceof ModelCallRefused) throw new UnrecoverableError(err.message);
      throw err;
    }
  };
}

/** Runs a job of the crawl queue. */
export function crawlProcessor(deps: {
  db: Database;
  fetcher: Fetcher;
  queue: Queue;
  perSweep: number;
  refreshDays: number;
}) {
  return async (job: Job) => {
    switch (job.name as JobName) {
      case "crawl-company":
        return crawlCompany(deps.db, deps.fetcher, job.data as JobTypes["crawl-company"]["data"]);
      case "crawl-sweep":
        return crawlSweep(deps.db, deps.queue, deps);
      default:
        throw new UnrecoverableError(`Unknown job "${job.name}" on the crawl queue`);
    }
  };
}

/** Runs a job of the agents queue. */
export function agentsProcessor(deps: {
  db: Database;
  /** Null when no AI key is set: scoring and the strategist then use the rules alone, and research does not run. */
  gateway: ModelGateway | null;
  fetcher: Fetcher;
  queue: Queue;
  perSweep: number;
  scorePerSweep: number;
  /** First emails queued per campaign per sweep. */
  draftPerSweep: number;
}) {
  return async (job: Job) => {
    switch (job.name as JobName) {
      case "research-company":
        if (!deps.gateway) throw new UnrecoverableError("Research needs an AI key");
        return researchCompany(
          deps.db,
          deps.gateway,
          deps.fetcher,
          job.data as JobTypes["research-company"]["data"],
          job.id,
        );
      case "research-sweep":
        return researchSweep(deps.db, deps.queue, deps);
      case "score-company":
        return scoreCompany(deps.db, deps.gateway, job.data as JobTypes["score-company"]["data"], job.id);
      case "score-sweep":
        return scoreSweep(deps.db, deps.queue, { perSweep: deps.scorePerSweep, aiConfigured: deps.gateway != null });
      case "plan-campaign":
        return planCampaign(deps.db, deps.gateway, job.data as JobTypes["plan-campaign"]["data"], job.id);
      case "plan-sweep":
        return planSweep(deps.db, deps.queue);
      case "draft-message":
        return draftMessage(deps.db, deps.gateway, job.data as JobTypes["draft-message"]["data"], job.id);
      case "draft-sweep":
        return draftSweep(deps.db, deps.queue, deps.draftPerSweep);
      default:
        throw new UnrecoverableError(`Unknown job "${job.name}" on the agents queue`);
    }
  };
}

/** The sending queue: the send sweep and the inbox sweep, which talk to Gmail. */
export function sendingProcessor(deps: { db: Database; transport: MailTransport & MailReader; opts: SendOptions }) {
  return async (job: Job) => {
    switch (job.name as JobName) {
      case "send-sweep":
        return sendSweep(deps.db, deps.transport, deps.opts);
      case "inbox-sweep":
        return inboxSweep(deps.db, deps.transport, { tokenKey: deps.opts.tokenKey });
      default:
        throw new UnrecoverableError(`Unknown job "${job.name}" on the sending queue`);
    }
  };
}
