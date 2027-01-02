import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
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
  ApiConflictResponse,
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
import { z } from "@xyratek/config/env";
import {
  type AudienceFilters,
  type CampaignStep,
  checkSteps,
  type Database,
  DEFAULT_STEPS,
  maskEmail,
  recordAudit,
  schema,
  selectAudience,
  tierFor,
  type Transaction,
  withWorkspace,
} from "@xyratek/db";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";

const OFFERS = ["configurator", "site3d", "automation"] as const;
const COUNTRIES = ["IN", "AE", "GB"] as const;
const TIERS = ["A", "B", "C"] as const;
const CHANNELS = ["email", "linkedin_task"] as const;
const STATUSES = ["draft", "active", "paused", "completed"] as const;
const BRAND_STATUSES = ["planned", "removed", "in_sequence", "finished"] as const;
const EDITORS = ["admin", "growth_manager"] as const;
const MESSAGE_STATUSES = ["drafted", "skipped", "approved", "rejected", "sent", "bounced"] as const;
/** The most first emails a campaign may send a day. Each mailbox has its own, lower limit (PR 23). */
const MAX_DAILY_CAP = 100;

class CampaignStepDto {
  @ApiProperty({ description: "Days after the first email; the first step is day 0." }) day: number;
  @ApiProperty({ enum: CHANNELS, description: "A LinkedIn task is sent by a person." })
  channel: (typeof CHANNELS)[number];
  @ApiProperty({ description: "What this step is for, in one line." }) goal: string;
}

class CampaignPlanDto {
  @ApiProperty() summary: string;
  @ApiProperty({ type: [CampaignStepDto] }) suggestedSteps: CampaignStepDto[];
  @ApiProperty({ type: [String] }) warnings: string[];
}

class CampaignSummaryDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: OFFERS }) offer: (typeof OFFERS)[number];
  @ApiProperty({ type: String, nullable: true }) icpName: string | null;
  @ApiProperty({ enum: COUNTRIES, isArray: true }) countries: (typeof COUNTRIES)[number][];
  @ApiProperty({ enum: TIERS, isArray: true }) tiers: (typeof TIERS)[number][];
  @ApiProperty({ type: [String], description: "Empty: every category." }) categories: string[];
  @ApiProperty({ enum: STATUSES }) status: (typeof STATUSES)[number];
  @ApiProperty({ type: [CampaignStepDto] }) steps: CampaignStepDto[];
  @ApiProperty() dailyCap: number;
  @ApiProperty({ description: "Brands planned (not removed)." }) brands: number;
  @ApiProperty({ description: "The strategist has been asked and has not answered yet." }) planPending: boolean;
  @ApiProperty({ type: String, nullable: true }) createdByName: string | null;
  @ApiProperty({ format: "date-time" }) createdAt: string;
}

class CampaignBrandDto {
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() name: string;
  @ApiProperty() domain: string;
  @ApiProperty({ enum: COUNTRIES }) country: (typeof COUNTRIES)[number];
  @ApiProperty({ type: String, nullable: true }) category: string | null;
  @ApiProperty({ description: "Fit for the campaign's offer when chosen." }) score: number;
  @ApiProperty({ enum: TIERS }) tier: (typeof TIERS)[number];
  @ApiProperty({ description: "1 is contacted first." }) position: number;
  @ApiProperty({ type: String, nullable: true, description: "What to lead with, from the strategist." }) angle:
    string | null;
  @ApiProperty({ enum: BRAND_STATUSES }) status: (typeof BRAND_STATUSES)[number];
}

class CampaignDraftCountsDto {
  @ApiProperty({ description: "Written, waiting for review." }) drafted: number;
  @ApiProperty({ description: "Could not be written: no contact we may email." }) skipped: number;
  @ApiProperty() approved: number;
  @ApiProperty() rejected: number;
  @ApiProperty() sent: number;
}

class MessageCitationDto {
  @ApiProperty() label: string;
  @ApiProperty() sourceUrl: string;
}

class CampaignMessageDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() brand: string;
  @ApiProperty({ type: String, nullable: true }) contactName: string | null;
  @ApiProperty({ type: String, nullable: true }) contactTitle: string | null;
  @ApiProperty({ type: String, nullable: true, description: "Masked for viewers." }) contactEmail: string | null;
  @ApiProperty({ description: "0 is the first email." }) step: number;
  @ApiProperty({ enum: MESSAGE_STATUSES }) status: (typeof MESSAGE_STATUSES)[number];
  @ApiProperty({ description: "As it would be sent, names filled in." }) subject: string;
  @ApiProperty() body: string;
  @ApiProperty({ type: [MessageCitationDto], description: "The findings it is based on." })
  citations: MessageCitationDto[];
  @ApiProperty({ type: [String], description: "Things to check before approving." }) warnings: string[];
  @ApiProperty({ description: "template-v1, or drafts-v1+model when AI wrote it." }) model: string;
  @ApiProperty({ format: "date-time" }) createdAt: string;
}

class CampaignDto extends CampaignSummaryDto {
  @ApiProperty({ type: CampaignPlanDto, nullable: true }) plan: CampaignPlanDto | null;
  @ApiProperty({ type: String, nullable: true, description: "rules-v1, or rules-v1+model when AI was used." })
  planModel: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true }) plannedAt: string | null;
  @ApiProperty({ description: "Someone asked for first emails; the drafting agent keeps two days ready." })
  draftsRequested: boolean;
  @ApiProperty({ type: CampaignDraftCountsDto, description: "First emails by status." }) drafts: CampaignDraftCountsDto;
  @ApiProperty({ type: [CampaignBrandDto], description: "In contact order; removed brands last." })
  audience: CampaignBrandDto[];
}

class AudienceSkippedDto {
  @ApiProperty() doNotContact: number;
  @ApiProperty() alreadyTalking: number;
  @ApiProperty() inOtherCampaign: number;
  @ApiProperty() noContact: number;
  @ApiProperty() icpMismatch: number;
}

class AudienceBrandDto {
  @ApiProperty() name: string;
  @ApiProperty({ enum: COUNTRIES }) country: (typeof COUNTRIES)[number];
  @ApiProperty({ type: String, nullable: true }) category: string | null;
  @ApiProperty() score: number;
  @ApiProperty({ enum: TIERS }) tier: (typeof TIERS)[number];
}

class CampaignPreviewDto {
  @ApiProperty({ description: "Brands that would be planned." }) count: number;
  @ApiProperty({ description: "Brands that fit beyond the size limit of 500." }) overLimit: number;
  @ApiProperty({ type: AudienceSkippedDto }) skipped: AudienceSkippedDto;
  @ApiProperty({ type: Object, description: "Count per country code." }) byCountry: Record<string, number>;
  @ApiProperty({ type: Object, description: "Count per tier." }) byTier: Record<string, number>;
  @ApiProperty({ type: [AudienceBrandDto], description: "The first 10, best first." }) top: AudienceBrandDto[];
}

class CampaignIcpOptionDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: OFFERS }) offer: (typeof OFFERS)[number];
}

class CampaignOfferOptionDto {
  @ApiProperty({ enum: OFFERS }) offer: (typeof OFFERS)[number];
  @ApiProperty() name: string;
  @ApiProperty() pitch: string;
  @ApiProperty({ type: [CampaignStepDto] }) defaultSteps: CampaignStepDto[];
}

class CampaignOptionsDto {
  @ApiProperty({ type: [CampaignOfferOptionDto], description: "Active lead offers." }) offers: CampaignOfferOptionDto[];
  @ApiProperty({ type: [CampaignIcpOptionDto] }) icps: CampaignIcpOptionDto[];
  @ApiProperty({ type: [String], description: "Categories of brands in the workspace." }) categories: string[];
  @ApiProperty() maxDailyCap: number;
}

class CampaignAudienceBody {
  @ApiProperty({ enum: OFFERS }) offer: string;
  @ApiProperty({ enum: COUNTRIES, isArray: true }) countries: string[];
  @ApiProperty({ enum: TIERS, isArray: true }) tiers: string[];
  @ApiPropertyOptional({ type: [String] }) categories?: string[];
  @ApiPropertyOptional({ format: "uuid", nullable: true, type: String }) icpId?: string | null;
}

class CampaignCreateBody extends CampaignAudienceBody {
  @ApiProperty() name: string;
  @ApiProperty({ type: [CampaignStepDto] }) steps: CampaignStepDto[];
  @ApiProperty() dailyCap: number;
}

class CampaignPatchBody {
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional({ type: [CampaignStepDto] }) steps?: CampaignStepDto[];
  @ApiPropertyOptional() dailyCap?: number;
}

class CampaignBrandsBody {
  @ApiProperty({ type: [String], format: "uuid" }) companyIds: string[];
  @ApiProperty({ enum: ["remove", "restore"] }) action: string;
}

class CampaignCreatedDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() brands: number;
}

class CampaignCountDto {
  @ApiProperty() updated: number;
}

class CampaignRefreshDto {
  @ApiProperty() brands: number;
  @ApiProperty() added: number;
  @ApiProperty() dropped: number;
}

const stepSchema = z.strictObject({
  day: z.number().int().min(0).max(45),
  channel: z.enum(CHANNELS),
  goal: z.string().trim().min(3).max(160),
});
const stepsSchema = z
  .array(stepSchema)
  .min(1)
  .max(6)
  .superRefine((steps, ctx) => {
    for (const message of checkSteps(steps)) ctx.addIssue({ code: "custom", message });
  });
const audienceSchema = {
  offer: z.enum(OFFERS),
  countries: z.array(z.enum(COUNTRIES)).min(1).max(3),
  tiers: z.array(z.enum(TIERS)).min(1).max(3),
  categories: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  icpId: z.uuid().nullable().optional(),
};
const previewSchema = z.strictObject(audienceSchema);
const createSchema = z.strictObject({
  ...audienceSchema,
  name: z.string().trim().min(3).max(80),
  steps: stepsSchema,
  dailyCap: z.number().int().min(1).max(MAX_DAILY_CAP),
});
const patchSchema = z
  .strictObject({
    name: z.string().trim().min(3).max(80).optional(),
    steps: stepsSchema.optional(),
    dailyCap: z.number().int().min(1).max(MAX_DAILY_CAP).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, "Nothing to change");
const brandsSchema = z.strictObject({
  companyIds: z.array(z.uuid()).min(1).max(500),
  action: z.enum(["remove", "restore"]),
});

type Campaign = typeof schema.campaigns.$inferSelect;

/**
 * Campaigns: one offer, sent to a chosen group of brands, with a set sequence. Created as drafts; nothing
 * is sent from here (sending arrives in PR 23, behind the review queue and the compliance gate). Everyone
 * reads; admins and growth managers create and change them.
 */
@ApiTags("campaigns")
@Controller("v1/campaigns")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class CampaignsController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get()
  @ApiOperation({ operationId: "listCampaigns", summary: "Every campaign, newest first" })
  @ApiOkResponse({ type: [CampaignSummaryDto] })
  async list(@CurrentCaller() { workspaceId }: Caller): Promise<CampaignSummaryDto[]> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const rows = await summaries(tx);
      return rows;
    });
  }

  @Get("options")
  @ApiOperation({
    operationId: "campaignOptions",
    summary: "What a new campaign can be set to: offers, ideal customer profiles, categories",
  })
  @ApiOkResponse({ type: CampaignOptionsDto })
  async options(@CurrentCaller() { workspaceId }: Caller): Promise<CampaignOptionsDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const services = await tx
        .select()
        .from(schema.services)
        .where(and(eq(schema.services.active, true), eq(schema.services.isLeadOffer, true)))
        .orderBy(asc(schema.services.name));
      const icps = await tx
        .select({ id: schema.icps.id, name: schema.icps.name, offer: schema.services.offer })
        .from(schema.icps)
        .innerJoin(schema.services, eq(schema.services.id, schema.icps.serviceId))
        .where(eq(schema.icps.active, true))
        .orderBy(asc(schema.icps.name));
      const categories = await tx.execute<{ category: string }>(
        sql`select distinct category from companies where category is not null order by category limit 200`,
      );
      const offers = services.flatMap((s) =>
        s.offer ? [{ offer: s.offer, name: s.name, pitch: s.pitch, defaultSteps: DEFAULT_STEPS[s.offer] }] : [],
      );
      return {
        offers: offers.filter((o, i) => offers.findIndex((x) => x.offer === o.offer) === i),
        icps: icps.flatMap((i) => (i.offer ? [{ id: i.id, name: i.name, offer: i.offer }] : [])),
        categories: categories.map((c) => c.category),
        maxDailyCap: MAX_DAILY_CAP,
      };
    });
  }

  @Post("preview")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "previewCampaignAudience",
    summary: "Which brands a campaign with these settings would reach, and why others are left out. Saves nothing",
  })
  @ApiBody({ type: CampaignAudienceBody })
  @ApiOkResponse({ type: CampaignPreviewDto })
  async preview(@CurrentCaller() { workspaceId }: Caller, @Body() body: unknown): Promise<CampaignPreviewDto> {
    const b = parseBody(previewSchema, body);
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const audience = await selectAudience(tx, await filtersFor(tx, b));
      const count = (key: (x: (typeof audience.brands)[number]) => string) =>
        audience.brands.reduce<Record<string, number>>((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {});
      return {
        count: audience.brands.length,
        overLimit: audience.overLimit,
        skipped: audience.skipped,
        byCountry: count((x) => x.country),
        byTier: count((x) => x.tier),
        top: audience.brands
          .slice(0, 10)
          .map((x) => ({ name: x.name, country: x.country, category: x.category, score: x.score, tier: x.tier })),
      };
    });
  }

  @Post()
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "createCampaign",
    summary: "Create a draft campaign and plan its audience",
    description:
      "Chooses the brands now, best fit first, and asks the strategist for a plan (within about a minute). Sends nothing.",
  })
  @ApiBody({ type: CampaignCreateBody })
  @ApiCreatedResponse({ type: CampaignCreatedDto })
  async create(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<CampaignCreatedDto> {
    const b = parseBody(createSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const filters = await filtersFor(tx, b);
      const [campaign] = await tx
        .insert(schema.campaigns)
        .values({
          workspaceId: caller.workspaceId,
          name: b.name,
          offer: b.offer,
          icpId: b.icpId ?? null,
          countries: b.countries,
          tiers: b.tiers,
          categories: b.categories,
          steps: b.steps,
          dailyCap: b.dailyCap,
          planRequestedAt: new Date(),
          createdByUserId: caller.devBypass ? null : caller.userId,
        })
        .returning();
      // Two people planning at once must not put a brand in two campaigns.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('campaign-audience'), hashtext(${caller.workspaceId}))`,
      );
      const audience = await selectAudience(tx, { ...filters, campaignId: campaign!.id });
      if (audience.brands.length) {
        await tx.insert(schema.campaignLeads).values(
          audience.brands.map((x, i) => ({
            workspaceId: caller.workspaceId,
            campaignId: campaign!.id,
            companyId: x.companyId,
            leadId: x.leadId,
            position: i + 1,
            score: x.score,
          })),
        );
      }
      await audit(tx, caller, "campaign.created", campaign!.id, { brands: audience.brands.length });
      return { id: campaign!.id, brands: audience.brands.length };
    });
  }

  @Get(":id")
  @ApiOperation({ operationId: "getCampaign", summary: "One campaign with its plan and audience" })
  @ApiOkResponse({ type: CampaignDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async get(@CurrentCaller() { workspaceId }: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<CampaignDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const [summary] = await summaries(tx, id);
      if (!summary) throw new NotFoundException("That campaign does not exist.");
      const [c] = await tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
      const audience = await tx
        .select({
          companyId: schema.campaignLeads.companyId,
          name: schema.companies.name,
          domain: schema.companies.domain,
          country: schema.companies.country,
          category: schema.companies.category,
          score: schema.campaignLeads.score,
          position: schema.campaignLeads.position,
          angle: schema.campaignLeads.angle,
          status: schema.campaignLeads.status,
        })
        .from(schema.campaignLeads)
        .innerJoin(schema.companies, eq(schema.companies.id, schema.campaignLeads.companyId))
        .where(eq(schema.campaignLeads.campaignId, id))
        .orderBy(sql`${schema.campaignLeads.status} = 'removed'`, asc(schema.campaignLeads.position));
      const counts = await tx
        .select({ status: schema.messages.status, n: sql<number>`count(*)::int` })
        .from(schema.messages)
        .where(and(eq(schema.messages.campaignId, id), eq(schema.messages.step, 0)))
        .groupBy(schema.messages.status);
      const count = (st: string) => counts.find((x) => x.status === st)?.n ?? 0;
      return {
        ...summary,
        draftsRequested: c!.draftsRequestedAt != null,
        drafts: {
          drafted: count("drafted"),
          skipped: count("skipped"),
          approved: count("approved"),
          rejected: count("rejected"),
          sent: count("sent") + count("bounced"),
        },
        plan: c!.plan ?? null,
        planModel: c!.planModel,
        plannedAt: c!.plannedAt?.toISOString() ?? null,
        audience: audience.map((a) => ({ ...a, tier: tierFor(a.score) })),
      };
    });
  }

  @Patch(":id")
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "updateCampaign", summary: "Change a draft's name, sequence or daily limit" })
  @ApiBody({ type: CampaignPatchBody })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async update(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<CampaignCountDto> {
    const b = parseBody(patchSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await draft(tx, id);
      await tx
        .update(schema.campaigns)
        .set({ ...b, updatedAt: new Date() })
        .where(eq(schema.campaigns.id, id));
      await audit(tx, caller, "campaign.updated", id, { fields: Object.keys(b) });
      return { updated: 1 };
    });
  }

  @Post(":id/refresh")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "refreshCampaignAudience",
    summary: "Choose the audience again with today's scores; removed brands stay removed",
  })
  @ApiOkResponse({ type: CampaignRefreshDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async refresh(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<CampaignRefreshDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const c = await draft(tx, id);
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('campaign-audience'), hashtext(${caller.workspaceId}))`,
      );
      const audience = await selectAudience(tx, {
        ...(await filtersFor(tx, { ...c, icpId: c.icpId })),
        campaignId: id,
      });
      const existing = await tx.select().from(schema.campaignLeads).where(eq(schema.campaignLeads.campaignId, id));
      const removed = new Set(existing.filter((e) => e.status === "removed").map((e) => e.companyId));
      const chosen = audience.brands.filter((x) => !removed.has(x.companyId));
      const keep = new Set(chosen.map((x) => x.companyId));
      const dropped = existing.filter((e) => e.status === "planned" && !keep.has(e.companyId));
      if (dropped.length) {
        await tx.delete(schema.campaignLeads).where(
          inArray(
            schema.campaignLeads.id,
            dropped.map((d) => d.id),
          ),
        );
      }
      const before = new Set(existing.map((e) => e.companyId));
      for (const [i, x] of chosen.entries()) {
        await tx
          .insert(schema.campaignLeads)
          .values({
            workspaceId: caller.workspaceId,
            campaignId: id,
            companyId: x.companyId,
            leadId: x.leadId,
            position: i + 1,
            score: x.score,
          })
          .onConflictDoUpdate({
            target: [schema.campaignLeads.campaignId, schema.campaignLeads.companyId],
            set: { position: i + 1, score: x.score, leadId: x.leadId, updatedAt: new Date() },
          });
      }
      await tx
        .update(schema.campaigns)
        .set({ planRequestedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.campaigns.id, id));
      const added = chosen.filter((x) => !before.has(x.companyId)).length;
      await audit(tx, caller, "campaign.audience_refreshed", id, {
        brands: chosen.length,
        added,
        dropped: dropped.length,
      });
      return { brands: chosen.length, added, dropped: dropped.length };
    });
  }

  @Post(":id/plan")
  @HttpCode(202)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "requestCampaignPlan",
    summary: "Ask the strategist for a new plan; it answers within about a minute",
  })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async requestPlan(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CampaignCountDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await draft(tx, id);
      await tx.update(schema.campaigns).set({ planRequestedAt: new Date() }).where(eq(schema.campaigns.id, id));
      await audit(tx, caller, "campaign.plan_requested", id, {});
      return { updated: 1 };
    });
  }

  @Post(":id/start")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "startCampaign",
    summary: "Start (or resume) a campaign: approved emails may go out, each one through the compliance gate",
  })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async start(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<CampaignCountDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const c = await notFinished(tx, id);
      if (c.status === "active") return { updated: 0 };
      const [planned] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.campaignLeads)
        .where(and(eq(schema.campaignLeads.campaignId, id), eq(schema.campaignLeads.status, "planned")));
      if (!planned?.n && c.status === "draft") throw new ConflictException("No brands are on the list.");
      await tx
        .update(schema.campaigns)
        .set({
          status: "active",
          startedAt: c.startedAt ?? new Date(),
          // Starting also keeps first emails drafted, if nobody pressed Write first emails yet.
          draftsRequestedAt: c.draftsRequestedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.campaigns.id, id));
      await audit(tx, caller, c.status === "paused" ? "campaign.resumed" : "campaign.started", id, {});
      return { updated: 1 };
    });
  }

  @Post(":id/pause")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "pauseCampaign", summary: "Pause a running campaign: nothing more goes out from it" })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async pause(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<CampaignCountDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const c = await notFinished(tx, id);
      if (c.status !== "active") throw new ConflictException("Only a running campaign can be paused.");
      await tx
        .update(schema.campaigns)
        .set({ status: "paused", updatedAt: new Date() })
        .where(eq(schema.campaigns.id, id));
      await audit(tx, caller, "campaign.paused", id, {});
      return { updated: 1 };
    });
  }

  @Post(":id/drafts")
  @HttpCode(202)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "requestCampaignDrafts",
    summary: "Ask the drafting agent to write first emails",
    description:
      "From then on it keeps about two days of first emails (twice the daily limit) drafted, in contact order. Every draft waits for review; nothing is sent.",
  })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async requestDrafts(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CampaignCountDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const c = await notFinished(tx, id);
      if (c.draftsRequestedAt) return { updated: 0 };
      await tx.update(schema.campaigns).set({ draftsRequestedAt: new Date() }).where(eq(schema.campaigns.id, id));
      await audit(tx, caller, "campaign.drafts_requested", id, {});
      return { updated: 1 };
    });
  }

  @Get(":id/messages")
  @ApiOperation({
    operationId: "listCampaignMessages",
    summary: "The campaign's emails, newest first (up to 200). Contact emails are masked for viewers",
  })
  @ApiOkResponse({ type: [CampaignMessageDto] })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async messages(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CampaignMessageDto[]> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [c] = await tx
        .select({ id: schema.campaigns.id })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, id));
      if (!c) throw new NotFoundException("That campaign does not exist.");
      const rows = await tx
        .select({
          m: schema.messages,
          brand: schema.companies.name,
          contactName: schema.contacts.name,
          contactTitle: schema.contacts.title,
          contactEmail: schema.contacts.email,
        })
        .from(schema.messages)
        .innerJoin(schema.companies, eq(schema.companies.id, schema.messages.companyId))
        .leftJoin(schema.contacts, eq(schema.contacts.id, schema.messages.contactId))
        .where(eq(schema.messages.campaignId, id))
        .orderBy(desc(schema.messages.createdAt), desc(schema.messages.id))
        .limit(200);
      const viewer = caller.role === "viewer";
      return rows.map(({ m, brand, contactName, contactTitle, contactEmail }) => ({
        id: m.id,
        companyId: m.companyId,
        brand,
        contactName,
        contactTitle,
        contactEmail: contactEmail ? (viewer ? maskEmail(contactEmail) : contactEmail) : null,
        step: m.step,
        status: m.status,
        subject: m.subject,
        body: m.body,
        citations: m.citations.map((x) => ({ label: x.label, sourceUrl: x.sourceUrl })),
        warnings: m.warnings,
        model: m.model,
        createdAt: m.createdAt.toISOString(),
      }));
    });
  }

  @Post(":id/brands")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "changeCampaignBrands",
    summary: "Take brands out of a campaign (their emails stop), or put them back",
  })
  @ApiBody({ type: CampaignBrandsBody })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async brands(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<CampaignCountDto> {
    const { companyIds, action } = parseBody(brandsSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await notFinished(tx, id);
      const updated = await tx
        .update(schema.campaignLeads)
        .set({
          // Put back where it was: in its sequence if its first email went out, else waiting to be emailed.
          status:
            action === "remove"
              ? "removed"
              : sql`case when exists (
                  select 1 from messages f
                  where f.campaign_lead_id = ${schema.campaignLeads.id} and f.step = 0 and f.sent_at is not null
                ) then 'in_sequence' else 'planned' end::campaign_lead_status`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.campaignLeads.campaignId, id),
            inArray(schema.campaignLeads.companyId, companyIds),
            action === "remove"
              ? inArray(schema.campaignLeads.status, ["planned", "in_sequence"])
              : eq(schema.campaignLeads.status, "removed"),
          ),
        )
        .returning({ id: schema.campaignLeads.id });
      if (updated.length && action === "remove") {
        // Their unsent drafts go too, so nobody reviews an email for a brand that is out.
        await tx.delete(schema.messages).where(
          and(
            inArray(
              schema.messages.campaignLeadId,
              updated.map((u) => u.id),
            ),
            inArray(schema.messages.status, ["drafted", "skipped"]),
          ),
        );
      }
      if (updated.length) {
        await audit(tx, caller, action === "remove" ? "campaign.brands_removed" : "campaign.brands_restored", id, {
          brands: updated.length,
        });
      }
      return { updated: updated.length };
    });
  }

  @Delete(":id")
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "deleteCampaign", summary: "Delete a draft campaign; its brands become free again" })
  @ApiOkResponse({ type: CampaignCountDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async remove(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<CampaignCountDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await draft(tx, id);
      await tx.delete(schema.campaigns).where(eq(schema.campaigns.id, id));
      await audit(tx, caller, "campaign.deleted", id, {});
      return { updated: 1 };
    });
  }
}

/** The audience filters for these settings; the ICP must belong to the same offer. */
async function filtersFor(
  tx: Transaction,
  b: {
    offer: AudienceFilters["offer"];
    countries: AudienceFilters["countries"];
    tiers: AudienceFilters["tiers"];
    categories: string[];
    icpId?: string | null;
  },
): Promise<AudienceFilters> {
  let icpRules = null;
  if (b.icpId) {
    const [icp] = await tx
      .select({ rules: schema.icps.rules, offer: schema.services.offer })
      .from(schema.icps)
      .innerJoin(schema.services, eq(schema.services.id, schema.icps.serviceId))
      .where(eq(schema.icps.id, b.icpId));
    if (!icp) throw new BadRequestException("icpId: that ideal customer profile does not exist.");
    if (icp.offer !== b.offer) throw new BadRequestException("icpId: that profile belongs to a different offer.");
    icpRules = icp.rules;
  }
  return { offer: b.offer, countries: b.countries, tiers: b.tiers, categories: b.categories, icpRules };
}

/** The campaign, if it exists and is still a draft. */
/** The campaign, if it exists and has not finished: drafts, running and paused campaigns. */
async function notFinished(tx: Transaction, id: string): Promise<Campaign> {
  const [c] = await tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
  if (!c) throw new NotFoundException("That campaign does not exist.");
  if (c.status === "completed") throw new ConflictException("This campaign has finished.");
  return c;
}

async function draft(tx: Transaction, id: string): Promise<Campaign> {
  const [c] = await tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
  if (!c) throw new NotFoundException("That campaign does not exist.");
  if (c.status !== "draft") throw new ConflictException("Only draft campaigns can be changed here.");
  return c;
}

async function summaries(tx: Transaction, id?: string): Promise<CampaignSummaryDto[]> {
  const rows = await tx
    .select({
      c: schema.campaigns,
      icpName: schema.icps.name,
      createdByName: schema.users.name,
      brands: sql<number>`(select count(*)::int from campaign_leads cl where cl.campaign_id = ${schema.campaigns.id} and cl.status <> 'removed')`,
    })
    .from(schema.campaigns)
    .leftJoin(schema.icps, eq(schema.icps.id, schema.campaigns.icpId))
    .leftJoin(schema.users, eq(schema.users.id, schema.campaigns.createdByUserId))
    .where(id ? eq(schema.campaigns.id, id) : undefined)
    .orderBy(desc(schema.campaigns.createdAt));
  return rows.map(({ c, icpName, createdByName, brands }) => ({
    id: c.id,
    name: c.name,
    offer: c.offer,
    icpName,
    countries: c.countries,
    tiers: c.tiers,
    categories: c.categories,
    status: c.status,
    steps: c.steps as CampaignStep[],
    dailyCap: c.dailyCap,
    brands,
    planPending: c.planRequestedAt != null && (c.plannedAt == null || c.plannedAt < c.planRequestedAt),
    createdByName,
    createdAt: c.createdAt.toISOString(),
  }));
}

const audit = (tx: Transaction, caller: Caller, action: string, entityId: string, data: Record<string, unknown>) =>
  recordAudit(tx, {
    workspaceId: caller.workspaceId,
    actorType: "user",
    actorId: caller.userId,
    action,
    entityType: "campaign",
    entityId,
    data,
  });
