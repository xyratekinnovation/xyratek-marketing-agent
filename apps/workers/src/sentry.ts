// Starts Sentry error reporting when SENTRY_DSN is set. Imported first in main.ts.
import * as Sentry from "@sentry/node";
import { SENTRY_DATA_COLLECTION, scrubEvent } from "@xyratek/config/sentry";
import { env } from "./env.js";

if (env.SENTRY_DSN) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    release: env.SENTRY_RELEASE,
    initialScope: { tags: { service: "workers" } },
    // Errors only; no performance tracing, no request bodies, cookies or IP addresses.
    tracesSampleRate: 0,
    dataCollection: SENTRY_DATA_COLLECTION,
    beforeSend: scrubEvent,
  });
}

export { Sentry };
