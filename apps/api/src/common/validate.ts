import { BadRequestException } from "@nestjs/common";
import type { z } from "@xyratek/config/env";

/** Parses a request body with a Zod schema; a mismatch becomes a 400 naming each problem. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    throw new BadRequestException(problems);
  }
  return result.data;
}
