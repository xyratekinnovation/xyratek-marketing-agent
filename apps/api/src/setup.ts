import { type INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from "@nestjs/swagger";
import { Logger } from "nestjs-pino";
import { env } from "./env.js";

/** Settings shared by the server, the tests and the OpenAPI export. */
export function configureApp(app: INestApplication) {
  app.useLogger(app.get(Logger));
  // Do not advertise the framework in response headers.
  (app.getHttpAdapter().getInstance() as { disable(setting: string): void }).disable("x-powered-by");
  // Lead imports send the CSV text (up to 5,000 rows); everything else is far smaller.
  (app as NestExpressApplication).useBodyParser("json", { limit: "4mb" });
  app.enableCors({ origin: env.CORS_ORIGINS, exposedHeaders: ["x-request-id"] });
  app.enableShutdownHooks();
  return app;
}

export function openApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("Xyratek marketing API")
    .setDescription(
      "Used by the dashboard and, later, the agents. Every error has the shape { error: { code, message, requestId } }.",
    )
    .setVersion("0.1.0")
    .build();
  return SwaggerModule.createDocument(app, config);
}
