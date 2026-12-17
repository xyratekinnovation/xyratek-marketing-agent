// Runs once when the Next.js server starts (both the Node.js and edge runtimes).
import * as Sentry from "@sentry/nextjs";
import { initSentry } from "@/lib/sentry";

export function register() {
  initSentry();
}

// Reports errors thrown while rendering or in route handlers.
export const onRequestError = Sentry.captureRequestError;
