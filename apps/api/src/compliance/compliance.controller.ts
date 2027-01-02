import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import {
  checkGate,
  COUNTRY_RULES,
  type Country,
  type Database,
  type GateResult,
  recordAudit,
  schema,
  withWorkspace,
} from "@xyratek/db";
import { and, asc, eq } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";
import { env } from "../env.js";

const COUNTRIES = ["IN", "AE", "GB"] as const;
const VERDICTS = ["pass", "wait", "block"] as const;

class CountryApprovalDto {
  @ApiProperty({ type: String, nullable: true }) byName: string | null;
  @ApiProperty({ format: "date-time" }) at: string;
  @ApiProperty() note: string;
}

class CountryRulesDto {
  @ApiProperty({ enum: COUNTRIES }) country: (typeof COUNTRIES)[number];
  @ApiProperty() name: string;
  @ApiProperty() law: string;
  @ApiProperty({ type: [String], description: "What the gate enforces, in words." }) rules: string[];
  @ApiProperty({ description: "What to ask in the privacy review." }) review: string;
  @ApiProperty({ type: CountryApprovalDto, nullable: true, description: "Null: nothing is sent to this country." })
  confirmed: CountryApprovalDto | null;
}

class ComplianceDto {
  @ApiProperty({ description: "The kill switch: nothing is sent while true." }) sendingPaused: boolean;
  @ApiProperty({ type: String, format: "date-time", nullable: true }) pausedAt: string | null;
  @ApiProperty({ type: String, nullable: true }) pausedByName: string | null;
  @ApiProperty({ description: "First emails the workspace may send in 24 hours." }) dailyLimit: number;
  @ApiProperty({ type: [CountryRulesDto] }) countries: CountryRulesDto[];
}

class GateReasonDto {
  @ApiProperty() code: string;
  @ApiProperty({ enum: ["wait", "block"] }) kind: "wait" | "block";
  @ApiProperty() words: string;
}

class GateItemDto {
  @ApiProperty({ format: "uuid" }) messageId: string;
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() brand: string;
  @ApiProperty({ enum: VERDICTS }) verdict: (typeof VERDICTS)[number];
  @ApiProperty({ type: [GateReasonDto] }) reasons: GateReasonDto[];
}

class GateReasonCountDto extends GateReasonDto {
  @ApiProperty({ description: "Approved emails with this reason." }) count: number;
}

class CampaignGateDto {
  @ApiProperty({ description: "Approved emails that would go out now." }) pass: number;
  @ApiProperty({ description: "Approved emails that must wait." }) wait: number;
  @ApiProperty({ description: "Approved emails that may not be sent as they are." }) block: number;
  @ApiProperty({ type: [GateReasonCountDto], description: "Reasons, most common first." })
  reasons: GateReasonCountDto[];
  @ApiProperty({ type: [GateItemDto], description: "Each approved, unsent email." }) items: GateItemDto[];
}

class ApproveCountryBody {
  @ApiProperty({ description: "Who checked the rules and what they said (10 to 500 characters)." }) note: string;
}

class ComplianceResultDto {
  @ApiProperty() ok: boolean;
}

const approveSchema = z.strictObject({ note: z.string().trim().min(10).max(500) });
const countrySchema = z.enum(COUNTRIES);

/**
 * The compliance gate's settings: the kill switch, the daily limit and each country's rules with the admin's
 * confirmation; and what the gate would say about a campaign's approved emails. Everyone reads; admins and
 * growth managers pause and resume; only admins confirm a country.
 */
@ApiTags("compliance")
@Controller("v1")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class ComplianceController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get("compliance")
  @ApiOperation({ operationId: "getCompliance", summary: "The kill switch, the daily limit and the country rules" })
  @ApiOkResponse({ type: ComplianceDto })
  async get(@CurrentCaller() { workspaceId }: Caller): Promise<ComplianceDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const [w] = await tx
        .select({ pausedAt: schema.workspaces.sendingPausedAt, pausedBy: schema.workspaces.sendingPausedBy })
        .from(schema.workspaces)
        .where(eq(schema.workspaces.id, workspaceId));
      const [pauser] = w?.pausedBy
        ? await tx.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, w.pausedBy))
        : [];
      const approvals = await tx
        .select({ a: schema.countryApprovals, byName: schema.users.name })
        .from(schema.countryApprovals)
        .leftJoin(schema.users, eq(schema.users.id, schema.countryApprovals.approvedByUserId))
        .orderBy(asc(schema.countryApprovals.country));
      return {
        sendingPaused: w?.pausedAt != null,
        pausedAt: w?.pausedAt?.toISOString() ?? null,
        pausedByName: pauser?.name ?? null,
        dailyLimit: env.SENDING_DAILY_LIMIT,
        countries: COUNTRIES.map((country) => {
          const rule = COUNTRY_RULES[country];
          const a = approvals.find((x) => x.a.country === country);
          return {
            country,
            name: rule.name,
            law: rule.law,
            rules: rule.rules,
            review: rule.review,
            confirmed: a ? { byName: a.byName, at: a.a.createdAt.toISOString(), note: a.a.note } : null,
          };
        }),
      };
    });
  }

  @Post("compliance/pause")
  @HttpCode(200)
  @Roles("admin", "growth_manager")
  @ApiOperation({ operationId: "pauseSending", summary: "Pause all sending in the workspace (the kill switch)" })
  @ApiOkResponse({ type: ComplianceResultDto })
  async pause(@CurrentCaller() caller: Caller): Promise<ComplianceResultDto> {
    return this.setPaused(caller, true);
  }

  @Post("compliance/resume")
  @HttpCode(200)
  @Roles("admin", "growth_manager")
  @ApiOperation({ operationId: "resumeSending", summary: "Resume sending after a pause" })
  @ApiOkResponse({ type: ComplianceResultDto })
  async resume(@CurrentCaller() caller: Caller): Promise<ComplianceResultDto> {
    return this.setPaused(caller, false);
  }

  @Post("compliance/countries/:country/confirm")
  @HttpCode(200)
  @Roles("admin")
  @ApiOperation({
    operationId: "confirmCountry",
    summary: "Confirm a country's rules were checked, so the gate may send there",
  })
  @ApiBody({ type: ApproveCountryBody })
  @ApiOkResponse({ type: ComplianceResultDto })
  async confirm(
    @CurrentCaller() caller: Caller,
    @Param("country") raw: string,
    @Body() body: unknown,
  ): Promise<ComplianceResultDto> {
    const country = parseCountry(raw);
    const { note } = parseBody(approveSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await tx
        .insert(schema.countryApprovals)
        .values({
          workspaceId: caller.workspaceId,
          country,
          note,
          approvedByUserId: caller.devBypass ? null : caller.userId,
        })
        .onConflictDoUpdate({
          target: [schema.countryApprovals.workspaceId, schema.countryApprovals.country],
          set: { note, approvedByUserId: caller.devBypass ? null : caller.userId, createdAt: new Date() },
        });
      await audit(tx, caller, "compliance.country_confirmed", { country });
      return { ok: true };
    });
  }

  @Delete("compliance/countries/:country/confirm")
  @Roles("admin")
  @ApiOperation({ operationId: "withdrawCountry", summary: "Withdraw a country's confirmation: sending there stops" })
  @ApiOkResponse({ type: ComplianceResultDto })
  async withdraw(@CurrentCaller() caller: Caller, @Param("country") raw: string): Promise<ComplianceResultDto> {
    const country = parseCountry(raw);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const gone = await tx
        .delete(schema.countryApprovals)
        .where(eq(schema.countryApprovals.country, country))
        .returning({ id: schema.countryApprovals.id });
      if (gone.length) await audit(tx, caller, "compliance.country_withdrawn", { country });
      return { ok: true };
    });
  }

  @Get("campaigns/:id/gate")
  @ApiOperation({
    operationId: "campaignGate",
    summary: "What the compliance gate would say now about each approved, unsent email in a campaign",
  })
  @ApiOkResponse({ type: CampaignGateDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async campaignGate(
    @CurrentCaller() { workspaceId }: Caller,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CampaignGateDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const [c] = await tx
        .select({ id: schema.campaigns.id })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, id));
      if (!c) throw new NotFoundException("That campaign does not exist.");
      const approved = await tx
        .select({ id: schema.messages.id, companyId: schema.messages.companyId, brand: schema.companies.name })
        .from(schema.messages)
        .innerJoin(schema.companies, eq(schema.companies.id, schema.messages.companyId))
        .where(and(eq(schema.messages.campaignId, id), eq(schema.messages.status, "approved")))
        .orderBy(asc(schema.messages.createdAt))
        .limit(200);
      const now = new Date();
      const items: GateItemDto[] = [];
      for (const m of approved) {
        const g: GateResult = await checkGate(tx, m.id, { dailyLimit: env.SENDING_DAILY_LIMIT, now });
        items.push({ messageId: m.id, companyId: m.companyId, brand: m.brand, ...g });
      }
      const counts = new Map<string, GateReasonCountDto>();
      for (const r of items.flatMap((i) => i.reasons)) {
        const seen = counts.get(r.code);
        if (seen) seen.count++;
        else counts.set(r.code, { ...r, count: 1 });
      }
      const n = (v: string) => items.filter((i) => i.verdict === v).length;
      return {
        pass: n("pass"),
        wait: n("wait"),
        block: n("block"),
        reasons: [...counts.values()].sort((a, b) => b.count - a.count || (a.kind === "block" ? -1 : 1)),
        items,
      };
    });
  }

  private setPaused(caller: Caller, paused: boolean) {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await tx
        .update(schema.workspaces)
        .set({
          sendingPausedAt: paused ? new Date() : null,
          sendingPausedBy: paused && !caller.devBypass ? caller.userId : null,
        })
        .where(eq(schema.workspaces.id, caller.workspaceId));
      await audit(tx, caller, paused ? "compliance.sending_paused" : "compliance.sending_resumed", {});
      return { ok: true };
    });
  }
}

function parseCountry(raw: string): Country {
  const r = countrySchema.safeParse(raw.toUpperCase());
  if (!r.success) throw new BadRequestException("country: use IN, AE or GB.");
  return r.data;
}

const audit = (
  tx: Parameters<Parameters<typeof withWorkspace>[2]>[0],
  caller: Caller,
  action: string,
  data: Record<string, unknown>,
) =>
  recordAudit(tx, {
    workspaceId: caller.workspaceId,
    actorType: "user",
    actorId: caller.userId,
    action,
    entityType: "workspace",
    entityId: caller.workspaceId,
    data,
  });
