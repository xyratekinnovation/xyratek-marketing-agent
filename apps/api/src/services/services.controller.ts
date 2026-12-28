import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  companyFacts,
  type Database,
  matchIcp,
  recordAudit,
  schema,
  type Transaction,
  withWorkspace,
} from "@xyratek/db";
import { asc, desc, eq } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";
import {
  icpBodySchema,
  icpPatchSchema,
  OFFERS,
  previewSchema,
  serviceBodySchema,
  servicePatchSchema,
} from "./rules.js";

const COUNTRIES = ["IN", "AE", "GB"] as const;
const PLATFORMS = ["shopify", "woocommerce", "magento", "custom", "unknown"] as const;

class OrderValueDto {
  @ApiPropertyOptional({ description: "Rupees" }) IN?: number;
  @ApiPropertyOptional({ description: "Dirhams" }) AE?: number;
  @ApiPropertyOptional({ description: "Pounds" }) GB?: number;
}

class RangeDto {
  @ApiPropertyOptional() min?: number;
  @ApiPropertyOptional() max?: number;
}

class IcpRulesDto {
  @ApiPropertyOptional({ enum: COUNTRIES, isArray: true }) countries?: (typeof COUNTRIES)[number][];
  @ApiPropertyOptional({ type: [String], example: ["Furniture", "Jewellery"] }) categories?: string[];
  @ApiPropertyOptional({ enum: PLATFORMS, isArray: true }) platforms?: (typeof PLATFORMS)[number][];
  @ApiPropertyOptional({ example: 4 }) minVariantsPerProduct?: number;
  @ApiPropertyOptional({ type: OrderValueDto, description: "Minimum typical order value, in each country's currency." })
  minOrderValue?: OrderValueDto;
  @ApiPropertyOptional({ type: RangeDto }) monthlyOrders?: RangeDto;
  @ApiPropertyOptional() needsMarketplace?: boolean;
  @ApiPropertyOptional({ type: [String], description: "Signals the research agent looks for." })
  requiredSignals?: string[];
  @ApiPropertyOptional({ type: [String], description: "Reasons to leave a brand out, in words." }) exclude?: string[];
  @ApiPropertyOptional({ type: [String], description: "Domains never selected." }) excludeDomains?: string[];
  @ApiPropertyOptional({ type: [String], example: ["Founder", "Head of e-commerce"] }) targetRoles?: string[];
  @ApiPropertyOptional() notes?: string;
}

class IcpDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ format: "uuid" }) serviceId: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: IcpRulesDto }) rules: IcpRulesDto;
  @ApiProperty() active: boolean;
  @ApiProperty({ format: "date-time" }) updatedAt: string;
}

class ServiceDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ example: "3D product configurator" }) name: string;
  @ApiProperty({ enum: OFFERS, nullable: true, description: "Set for the three launch offers." })
  offer: (typeof OFFERS)[number] | null;
  @ApiProperty() pitch: string;
  @ApiProperty({ type: [String], description: "Proof the agents may cite in outreach." }) proofPoints: string[];
  @ApiProperty({ type: Number, nullable: true, example: 250000 }) startingPriceInr: number | null;
  @ApiProperty({ description: "Agents prospect for lead offers only." }) isLeadOffer: boolean;
  @ApiProperty() active: boolean;
  @ApiProperty({ type: [IcpDto] }) icps: IcpDto[];
}

class ServicesResponse {
  @ApiProperty({ type: [ServiceDto] }) data: ServiceDto[];
}

class ServiceBody {
  @ApiProperty() name: string;
  @ApiPropertyOptional({ enum: OFFERS, nullable: true }) offer?: (typeof OFFERS)[number] | null;
  @ApiPropertyOptional() pitch?: string;
  @ApiPropertyOptional({ type: [String] }) proofPoints?: string[];
  @ApiPropertyOptional({ type: Number, nullable: true }) startingPriceInr?: number | null;
  @ApiPropertyOptional() isLeadOffer?: boolean;
  @ApiPropertyOptional() active?: boolean;
}

class ServicePatch {
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional({ enum: OFFERS, nullable: true }) offer?: (typeof OFFERS)[number] | null;
  @ApiPropertyOptional() pitch?: string;
  @ApiPropertyOptional({ type: [String] }) proofPoints?: string[];
  @ApiPropertyOptional({ type: Number, nullable: true }) startingPriceInr?: number | null;
  @ApiPropertyOptional() isLeadOffer?: boolean;
  @ApiPropertyOptional() active?: boolean;
}

class IcpBody {
  @ApiProperty({ example: "Configurator: furniture, India" }) name: string;
  @ApiPropertyOptional({ type: IcpRulesDto }) rules?: IcpRulesDto;
  @ApiPropertyOptional() active?: boolean;
}

class IcpPatch {
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional({ type: IcpRulesDto, description: "Replaces the rules as a whole." }) rules?: IcpRulesDto;
  @ApiPropertyOptional() active?: boolean;
}

class MatchExampleDto {
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: [String], description: "Rules not yet checkable for this brand." }) unknown: string[];
}

class NearMissDto {
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: [String] }) failed: string[];
}

class MatchPreviewResponse {
  @ApiProperty({ description: "Companies in the workspace." }) total: number;
  @ApiProperty({ description: "Companies that break no rule." }) matching: number;
  @ApiProperty({ description: "Of those, how many still have rules the research agent must check." })
  matchingWithUnknowns: number;
  @ApiProperty({ type: [MatchExampleDto], description: "Up to 10 matching companies." }) examples: MatchExampleDto[];
  @ApiProperty({ type: [NearMissDto], description: "Up to 5 companies that break exactly one rule." })
  nearMisses: NearMissDto[];
}

class PreviewBody {
  @ApiProperty({ type: IcpRulesDto }) rules: IcpRulesDto;
}

const EDITORS = ["admin", "growth_manager"] as const;

/**
 * Services and ideal customer profiles (ICPs): what we sell and who to sell it to. Everyone in the
 * workspace can read them; admins and growth managers change them. Agents read the active lead
 * offers and their active ICPs (loadTargeting in @xyratek/db), so a change here steers the next run.
 * Nothing is deleted: a service or ICP is switched off, so past leads keep their history.
 */
@ApiTags("services")
@Controller("v1")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class ServicesController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get("services")
  @ApiOperation({ operationId: "listServices", summary: "All services with their ICPs, lead offers first" })
  @ApiOkResponse({ type: ServicesResponse })
  async list(@CurrentCaller() { workspaceId }: Caller): Promise<ServicesResponse> {
    return { data: await withWorkspace(this.db, workspaceId, (tx) => loadServices(tx)) };
  }

  @Post("services")
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "createService", summary: "Add a service" })
  @ApiBody({ type: ServiceBody })
  @ApiCreatedResponse({ type: ServiceDto })
  async create(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<ServiceDto> {
    const input = parseBody(serviceBodySchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [row] = await tx
        .insert(schema.services)
        .values({ ...input, workspaceId: caller.workspaceId })
        .returning({ id: schema.services.id });
      await audit(tx, caller, "service.created", "service", row!.id, { fields: Object.keys(input) });
      return (await loadServices(tx, row!.id))[0]!;
    });
  }

  @Patch("services/:id")
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "updateService", summary: "Change a service" })
  @ApiBody({ type: ServicePatch })
  @ApiOkResponse({ type: ServiceDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async update(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<ServiceDto> {
    const input = parseBody(servicePatchSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const updated = await tx
        .update(schema.services)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(schema.services.id, id))
        .returning({ id: schema.services.id });
      if (!updated.length) throw new NotFoundException("That service does not exist.");
      await audit(tx, caller, "service.updated", "service", id, { fields: Object.keys(input) });
      return (await loadServices(tx, id))[0]!;
    });
  }

  @Post("services/:id/icps")
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "createIcp", summary: "Add an ideal customer profile to a service" })
  @ApiBody({ type: IcpBody })
  @ApiCreatedResponse({ type: IcpDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async createIcp(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) serviceId: string,
    @Body() body: unknown,
  ): Promise<IcpDto> {
    const input = parseBody(icpBodySchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [service] = await tx
        .select({ id: schema.services.id })
        .from(schema.services)
        .where(eq(schema.services.id, serviceId));
      if (!service) throw new NotFoundException("That service does not exist.");
      const [row] = await tx
        .insert(schema.icps)
        .values({ ...input, serviceId, workspaceId: caller.workspaceId })
        .returning();
      await audit(tx, caller, "icp.created", "icp", row!.id, { serviceId, rules: Object.keys(input.rules) });
      return icpDto(row!);
    });
  }

  @Patch("icps/:id")
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "updateIcp", summary: "Change an ideal customer profile" })
  @ApiBody({ type: IcpPatch })
  @ApiOkResponse({ type: IcpDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async updateIcp(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<IcpDto> {
    const input = parseBody(icpPatchSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [row] = await tx
        .update(schema.icps)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(schema.icps.id, id))
        .returning();
      if (!row) throw new NotFoundException("That ideal customer profile does not exist.");
      await audit(tx, caller, "icp.updated", "icp", id, {
        fields: Object.keys(input),
        ...(input.rules ? { rules: Object.keys(input.rules) } : {}),
      });
      return icpDto(row);
    });
  }

  @Post("icps/preview")
  @HttpCode(200)
  @ApiOperation({
    operationId: "previewIcp",
    summary: "How many companies in the workspace fit these rules",
    description: "Checks the rules without saving them, so an edit can be tried before it steers the agents.",
  })
  @ApiBody({ type: PreviewBody })
  @ApiOkResponse({ type: MatchPreviewResponse })
  async preview(@CurrentCaller() { workspaceId }: Caller, @Body() body: unknown): Promise<MatchPreviewResponse> {
    const { rules } = parseBody(previewSchema, body);
    const companies = await withWorkspace(this.db, workspaceId, (tx) =>
      companyFacts(tx).orderBy(asc(schema.companies.name)),
    );
    const result: MatchPreviewResponse = {
      total: companies.length,
      matching: 0,
      matchingWithUnknowns: 0,
      examples: [],
      nearMisses: [],
    };
    for (const c of companies) {
      const m = matchIcp(rules, c);
      if (m.matches) {
        result.matching++;
        if (m.unknown.length) result.matchingWithUnknowns++;
        if (result.examples.length < 10) result.examples.push({ companyId: c.id, name: c.name, unknown: m.unknown });
      } else if (m.failed.length === 1 && result.nearMisses.length < 5) {
        result.nearMisses.push({ companyId: c.id, name: c.name, failed: m.failed });
      }
    }
    return result;
  }
}

type IcpRow = typeof schema.icps.$inferSelect;

function icpDto(r: IcpRow): IcpDto {
  return {
    id: r.id,
    serviceId: r.serviceId,
    name: r.name,
    rules: r.rules,
    active: r.active,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Services (one, or all) with their ICPs; lead offers first, then by name. */
async function loadServices(tx: Transaction, onlyId?: string): Promise<ServiceDto[]> {
  const s = schema.services;
  const services = await tx
    .select()
    .from(s)
    .where(onlyId ? eq(s.id, onlyId) : undefined)
    .orderBy(desc(s.isLeadOffer), desc(s.active), asc(s.name));
  const icps = await tx
    .select()
    .from(schema.icps)
    .where(onlyId ? eq(schema.icps.serviceId, onlyId) : undefined)
    .orderBy(desc(schema.icps.active), asc(schema.icps.name));
  return services.map((r) => ({
    id: r.id,
    name: r.name,
    offer: r.offer,
    pitch: r.pitch,
    proofPoints: r.proofPoints,
    startingPriceInr: r.startingPriceInr,
    isLeadOffer: r.isLeadOffer,
    active: r.active,
    icps: icps.filter((i) => i.serviceId === r.id).map(icpDto),
  }));
}

/** Records which fields changed, never their text: pitches and notes stay out of the log. */
function audit(
  tx: Transaction,
  caller: Caller,
  action: string,
  entityType: string,
  entityId: string,
  data: Record<string, unknown>,
) {
  return recordAudit(tx, {
    workspaceId: caller.workspaceId,
    actorType: "user",
    actorId: caller.userId,
    action,
    entityType,
    entityId,
    data,
  });
}
