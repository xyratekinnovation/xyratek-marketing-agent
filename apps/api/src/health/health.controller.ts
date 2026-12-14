import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiProperty, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import { type Database } from "@xyratek/db";
import { sql } from "drizzle-orm";
import { ErrorResponse } from "../common/errors.js";
import { DB } from "../database/database.module.js";

class HealthResponse {
  @ApiProperty({ example: "ok" })
  status: "ok";
}

class ReadyResponse extends HealthResponse {
  @ApiProperty({ example: { database: "ok" } })
  checks: { database: "ok" };
}

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** The process is up. Used by the server to restart a stuck API. */
  @Get()
  @ApiOperation({ summary: "Liveness: the process is up" })
  @ApiOkResponse({ type: HealthResponse })
  live(): HealthResponse {
    return { status: "ok" };
  }

  /** The API can serve requests: the database answers. */
  @Get("ready")
  @ApiOperation({ summary: "Readiness: the database answers" })
  @ApiOkResponse({ type: ReadyResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  async ready(): Promise<ReadyResponse> {
    try {
      await this.db.execute(sql`select 1`);
    } catch {
      throw new ServiceUnavailableException("The database is not reachable.");
    }
    return { status: "ok", checks: { database: "ok" } };
  }
}
