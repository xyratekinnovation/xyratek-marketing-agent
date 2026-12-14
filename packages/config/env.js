// Validates environment variables once, at start-up, so a missing or malformed value
// stops the app with a clear message instead of failing later in a request.
import { z } from "zod";

/**
 * @template {z.ZodRawShape} T
 * @param {{ schema: T, runtimeEnv?: Record<string, string | undefined>, skipValidation?: boolean }} options
 */
export function createEnv({ schema, runtimeEnv = process.env, skipValidation = false }) {
  const parser = z.object(schema);
  if (skipValidation) return /** @type {z.infer<typeof parser>} */ (runtimeEnv);
  const result = parser.safeParse(runtimeEnv);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment variables. Check your .env file against .env.example:\n${problems}`);
  }
  return result.data;
}

export { z };
