import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import { type Job, UnrecoverableError } from "bullmq";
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
