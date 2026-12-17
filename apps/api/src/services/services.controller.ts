import { Controller, Get, Inject, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { type Database, schema, withWorkspace } from "@xyratek/db";
import { asc, desc } from "drizzle-orm";
import { ErrorResponse } from "../common/errors.js";
import { AuthGuard, type Caller, CurrentCaller } from "../common/auth.guard.js";
import { DB } from "../database/database.module.js";

const OFFERS = ["configurator", "site3d", "automation"] as const;

class ServiceDto {
  @ApiProperty({ format: "uuid" })
  id: string;

  @ApiProperty({ example: "3D product configurator" })
  name: string;

  @ApiProperty({ enum: OFFERS, nullable: true, description: "Set for the three launch offers." })
  offer: (typeof OFFERS)[number] | null;

  @ApiProperty()
  pitch: string;

  @ApiProperty({ type: [String], description: "Proof the agents may cite in outreach." })
  proofPoints: string[];

  @ApiProperty({ type: Number, nullable: true, example: 250000 })
  startingPriceInr: number | null;

  @ApiProperty()
  isLeadOffer: boolean;
}

class ServicesResponse {
  @ApiProperty({ type: [ServiceDto] })
  data: ServiceDto[];
}

@ApiTags("services")
@Controller("v1/services")
@UseGuards(AuthGuard)
export class ServicesController {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Active services in the workspace, lead offers first. */
  @Get()
  @ApiOperation({ operationId: "listServices", summary: "Active services, lead offers first" })
  @ApiOkResponse({ type: ServicesResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  async list(@CurrentCaller() { workspaceId }: Caller): Promise<ServicesResponse> {
    const s = schema.services;
    const rows = await withWorkspace(this.db, workspaceId, (tx) =>
      tx
        .select({
          id: s.id,
          name: s.name,
          offer: s.offer,
          pitch: s.pitch,
          proofPoints: s.proofPoints,
          startingPriceInr: s.startingPriceInr,
          isLeadOffer: s.isLeadOffer,
          active: s.active,
        })
        .from(s)
        .orderBy(desc(s.isLeadOffer), asc(s.name)),
    );
    return { data: rows.filter((r) => r.active).map(({ active: _active, ...r }) => r) };
  }
}
