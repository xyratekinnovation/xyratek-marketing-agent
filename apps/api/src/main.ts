import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module.js";
import { env } from "./env.js";
import { configureApp, openApiDocument } from "./setup.js";

const app = configureApp(await NestFactory.create(AppModule, { bufferLogs: true }));
if (env.NODE_ENV !== "production") {
  // Interactive docs for local development only.
  SwaggerModule.setup("docs", app, openApiDocument(app));
}
await app.listen(env.API_PORT);
console.warn(`API listening on http://localhost:${env.API_PORT} (docs at /docs)`);
