import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import { ErrorFilter } from "./common/error.filter.js";
import { DatabaseModule } from "./database/database.module.js";
import { env } from "./env.js";
import { AgentsController } from "./agents/agents.controller.js";
import { CampaignsController } from "./campaigns/campaigns.controller.js";
import { ComplianceController } from "./compliance/compliance.controller.js";
import { InboxController } from "./inbox/inbox.controller.js";
import { MailboxesController } from "./mailboxes/mailboxes.controller.js";
import { MessagesController, ReviewController } from "./review/review.controller.js";
import { HealthController } from "./health/health.controller.js";
import { MeController } from "./me/me.controller.js";
import { ImportsController } from "./imports/imports.controller.js";
import { LeadsController } from "./leads/leads.controller.js";
import { ServicesController } from "./services/services.controller.js";
import { TeamController } from "./team/team.controller.js";

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        // Tests stay quiet; set LOG_LEVEL to see request logs elsewhere.
        level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
        // Reuse an incoming x-request-id (from the proxy) or make one, and send it back.
        genReqId: (req, res) => {
          const incoming = req.headers["x-request-id"];
          const id = typeof incoming === "string" && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
          res.setHeader("x-request-id", id);
          return id;
        },
        // Never log credentials.
        redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
        transport:
          env.NODE_ENV === "development" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
        autoLogging: { ignore: (req) => req.url?.startsWith("/health") ?? false },
      },
    }),
    DatabaseModule,
  ],
  controllers: [
    AgentsController,
    CampaignsController,
    ReviewController,
    ComplianceController,
    MailboxesController,
    InboxController,
    MessagesController,
    HealthController,
    ImportsController,
    MeController,
    LeadsController,
    ServicesController,
    TeamController,
  ],
  providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule {}
