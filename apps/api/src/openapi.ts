// Writes the OpenAPI document to packages/api-client so the typed client can be regenerated.
// Run with `pnpm --filter @xyratek/api openapi`. Needs no database: nothing connects until a query runs.
import "reflect-metadata";
import { writeFileSync } from "node:fs";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { openApiDocument } from "./setup.js";

const app = await NestFactory.create(AppModule, { logger: false });
const target = new URL("../../../packages/api-client/openapi.json", import.meta.url);
writeFileSync(target, JSON.stringify(openApiDocument(app), null, 2) + "\n");
await app.close();
console.warn(`Wrote ${target.pathname}`);
