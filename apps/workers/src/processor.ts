import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import type { Database } from "@xyratek/db";
import { type Job, type Queue, UnrecoverableError } from "bullmq";
import type { Fetcher } from "./crawler/fetch.js";
import { crawlCompany } from "./jobs/crawl-company.js";
import { crawlSweep } from "./jobs/crawl-sweep.js";
import { researchCompany } from "./jobs/research-company.js";
import { researchSweep } from "./jobs/research-sweep.js";
import { modelSmokeTest } from "./jobs/model-smoke-test.js";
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
  gateway: ModelGateway;
  fetcher: Fetcher;
  queue: Queue;
  perSweep: number;
}) {
  return async (job: Job) => {
    switch (job.name as JobName) {
      case "research-company":
        return researchCompany(
          deps.db,
          deps.gateway,
          deps.fetcher,
          job.data as JobTypes["research-company"]["data"],
          job.id,
        );
      case "research-sweep":
        return researchSweep(deps.db, deps.queue, deps);
      default:
        throw new UnrecoverableError(`Unknown job "${job.name}" on the agents queue`);
    }
  };
}
