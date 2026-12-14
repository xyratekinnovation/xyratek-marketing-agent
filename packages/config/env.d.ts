import { z } from "zod";

export declare function createEnv<T extends z.ZodRawShape>(options: {
  schema: T;
  runtimeEnv?: Record<string, string | undefined>;
  skipValidation?: boolean;
}): z.infer<z.ZodObject<T>>;

export { z };
