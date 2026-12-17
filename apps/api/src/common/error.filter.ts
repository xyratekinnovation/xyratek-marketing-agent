import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Request, Response } from "express";
import { Sentry } from "../sentry.js";
import type { ErrorResponse } from "./errors.js";

const CODES: Record<number, string> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "unprocessable",
  429: "rate_limited",
  503: "unavailable",
};

/**
 * Turns every error into `{ error: { code, message, requestId } }`. Unexpected errors are logged
 * in full but the client only sees a generic message, so internals never leak.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger("ErrorFilter");

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: string | number }>();
    const res = http.getResponse<Response>();
    const requestId = req.id === undefined ? undefined : String(req.id);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = "Something went wrong on our side. Try again, and quote the request id if it keeps happening.";
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      const raw = typeof body === "string" ? body : (body as { message?: string | string[] }).message;
      message = Array.isArray(raw) ? raw.join("; ") : (raw ?? exception.message);
    } else {
      this.logger.error({ err: exception, requestId }, "Unhandled error");
      // Only unexpected errors go to Sentry; 4xx answers are the client's mistake, not ours.
      Sentry.captureException(exception, { tags: { requestId } });
    }

    const payload: ErrorResponse = { error: { code: CODES[status] ?? "internal_error", message, requestId } };
    res.status(status).json(payload);
  }
}
