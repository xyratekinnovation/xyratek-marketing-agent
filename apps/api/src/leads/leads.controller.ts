import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import { type Database, maskEmail, recordAudit, schema, type Transaction, withWorkspace } from "@xyratek/db";
import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";

const OFFERS = ["configurator", "site3d", "automation"] as const;
const COUNTRIES = ["IN", "AE", "GB"] as const;
const TIERS = ["A", "B", "C"] as const;
const STATUSES = [
  "discovered",
  "researched",
  "qualified",
  "drafted",
  "approved",
  "in_sequence",
  "replied",
  "meeting",
  "closed",
] as const;
const PLATFORMS = ["shopify", "woocommerce", "magento", "custom", "unknown"] as const;
const SORTS = ["fit", "newest", "name"] as const;
type Offer = (typeof OFFERS)[number];

class FitDto {
  @ApiProperty({ type: Number, nullable: true }) configurator: number | null;
  @ApiProperty({ type: Number, nullable: true }) site3d: number | null;
  @ApiProperty({ type: Number, nullable: true }) automation: number | null;
}

class LeadRowDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() name: string;
  @ApiProperty() domain: string;
  @ApiProperty({ enum: COUNTRIES }) country: (typeof COUNTRIES)[number];
  @ApiProperty({ type: String, nullable: true }) city: string | null;
  @ApiProperty({ type: String, nullable: true }) category: string | null;
  @ApiProperty({ enum: PLATFORMS }) platform: (typeof PLATFORMS)[number];
  @ApiProperty({ type: FitDto, description: "Latest score per offer, 0 to 100; null when not scored yet." })
  fit: FitDto;
  @ApiProperty({ enum: OFFERS, nullable: true }) recommendedOffer: Offer | null;
  @ApiProperty({ enum: TIERS, nullable: true }) tier: (typeof TIERS)[number] | null;
  @ApiProperty({ enum: STATUSES }) status: (typeof STATUSES)[number];
  @ApiProperty({ format: "uuid", nullable: true, type: String }) ownerUserId: string | null;
  @ApiProperty({ type: String, nullable: true }) ownerName: string | null;
  @ApiProperty({ description: "The brand's domain is on the suppression list." }) doNotContact: boolean;
  @ApiProperty({ format: "date-time" }) addedAt: string;
}

class LeadListResponse {
  @ApiProperty({ type: [LeadRowDto] }) data: LeadRowDto[];
  @ApiProperty({ description: "Leads matching the filters, before paging." }) total: number;
  @ApiProperty() limit: number;
  @ApiProperty() offset: number;
}

class ScoreDto {
  @ApiProperty({ enum: OFFERS }) offer: Offer;
  @ApiProperty() score: number;
  @ApiProperty({ type: [String], description: "Why, in words." }) reasons: string[];
  @ApiProperty({ description: "Rules version and model that produced the score." }) modelVersion: string;
  @ApiProperty({ format: "date-time" }) scoredAt: string;
}

class CompanyLeadDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ type: String, nullable: true, description: "The ICP this lead is worked for." }) icpName:
    string | null;
  @ApiProperty({ enum: STATUSES }) status: (typeof STATUSES)[number];
  @ApiProperty({ enum: TIERS, nullable: true }) tier: (typeof TIERS)[number] | null;
  @ApiProperty({ enum: OFFERS, nullable: true }) recommendedOffer: Offer | null;
  @ApiProperty({ type: String, nullable: true }) ownerName: string | null;
  @ApiProperty({ type: [ScoreDto], description: "Latest score per offer." }) scores: ScoreDto[];
}

class ContactDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) title: string | null;
  @ApiProperty({ type: String, nullable: true, description: "Masked (k•••@brand.example) for Viewers." })
  email: string | null;
  @ApiProperty({ enum: ["unverified", "valid", "risky", "invalid"] }) emailStatus: string;
  @ApiProperty({ enum: ["legitimate_interest", "consent", "blocked_consent_required"] }) lawfulBasis: string;
  @ApiProperty({ type: String, nullable: true }) basisNote: string | null;
  @ApiProperty() source: string;
}

class SignalDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() label: string;
  @ApiProperty() detail: string;
  @ApiProperty() sourceUrl: string;
  @ApiProperty({ format: "date-time" }) seenAt: string;
  @ApiProperty({ enum: OFFERS, isArray: true }) supports: Offer[];
  @ApiProperty({ description: "Who found it: crawler, research, manual or sample." }) origin: string;
}

class ResearchDto {
  @ApiProperty({ type: String, nullable: true, description: "The research agent's summary, from public pages." })
  summary: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true }) researchedAt: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ["ok", "no_pages", "refused", "error"] }) status: string | null;
  @ApiProperty({ type: String, nullable: true, description: "The model that wrote it." }) model: string | null;
}

class EventDto {
  @ApiProperty({ format: "date-time" }) at: string;
  @ApiProperty() text: string;
}

class WebsiteCheckDto {
  @ApiProperty({ type: String, format: "date-time", nullable: true }) checkedAt: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ["ok", "blocked_by_robots", "unreachable", "error"] })
  status: string | null;
  @ApiProperty({ type: String, nullable: true, description: "One plain sentence about the last check." }) note:
    string | null;
  @ApiProperty({ description: "A check has been asked for and is waiting for the crawler." }) requested: boolean;
}

class PitchDto {
  @ApiProperty({ enum: OFFERS }) offer: Offer;
  @ApiProperty() serviceName: string;
  @ApiProperty() pitch: string;
}

class CompanyDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() name: string;
  @ApiProperty() domain: string;
  @ApiProperty({ enum: COUNTRIES }) country: (typeof COUNTRIES)[number];
  @ApiProperty({ type: String, nullable: true }) city: string | null;
  @ApiProperty({ type: String, nullable: true }) category: string | null;
  @ApiProperty({ enum: PLATFORMS }) platform: (typeof PLATFORMS)[number];
  @ApiProperty({ type: Number, nullable: true }) skuCount: number | null;
  @ApiProperty({ type: Number, nullable: true }) variantsPerProduct: number | null;
  @ApiProperty({ type: Number, nullable: true, description: "In the local currency." }) typicalOrderValue:
    number | null;
  @ApiProperty({ type: String, nullable: true }) currency: string | null;
  @ApiProperty({ type: Number, nullable: true }) monthlyOrdersEstimate: number | null;
  @ApiProperty({ type: String, nullable: true }) employeesRange: string | null;
  @ApiProperty({ type: [String] }) marketplaces: string[];
  @ApiProperty({ type: Boolean, nullable: true }) hasArViewer: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true }) offersCod: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true }) hasWhatsapp: boolean | null;
  @ApiProperty() source: string;
  @ApiProperty() doNotContact: boolean;
  @ApiProperty({ format: "date-time" }) addedAt: string;
  @ApiProperty({ type: WebsiteCheckDto }) websiteCheck: WebsiteCheckDto;
  @ApiProperty({ type: ResearchDto }) research: ResearchDto;
  @ApiProperty({ type: [CompanyLeadDto] }) leads: CompanyLeadDto[];
  @ApiProperty({ type: [ContactDto] }) contacts: ContactDto[];
  @ApiProperty({ type: [SignalDto], description: "Newest first." }) signals: SignalDto[];
  @ApiProperty({ type: PitchDto, nullable: true, description: "The recommended offer's pitch from Services." })
  pitch: PitchDto | null;
  @ApiProperty({ type: [EventDto], description: "What happened to this brand, newest first." }) timeline: EventDto[];
}

class LeadActionBody {
  @ApiProperty({ type: [String], format: "uuid", maxItems: 500 }) leadIds: string[];
  @ApiProperty({ enum: ["assign_to_me", "unassign", "do_not_contact"] }) action: string;
}

class LeadActionResponse {
  @ApiProperty({ description: "Leads the action applied to." }) updated: number;
}

class ExportResponse {
  @ApiProperty({ description: "CSV text: brands, scores and status. No contact details." }) csv: string;
  @ApiProperty() rows: number;
}

const listSchema = z.object({
  country: z.enum(COUNTRIES).optional(),
  offer: z.enum(OFFERS).optional(),
  tier: z.enum(TIERS).optional(),
  status: z.enum(STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(SORTS).default("fit"),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
type ListQuery = z.infer<typeof listSchema>;

const actionSchema = z.strictObject({
  leadIds: z.array(z.uuid()).min(1).max(500),
  action: z.enum(["assign_to_me", "unassign", "do_not_contact"]),
});

const EDITORS = ["admin", "growth_manager"] as const;
const STATUS_WORDS: Record<(typeof STATUSES)[number], string> = {
  discovered: "Discovered",
  researched: "Researched",
  qualified: "Qualified",
  drafted: "Draft ready",
  approved: "Approved",
  in_sequence: "In sequence",
  replied: "Replied",
  meeting: "Meeting",
  closed: "Closed",
};

/**
 * Leads (a company worked for one ICP) and the companies behind them. Everyone in the workspace can read;
 * admins and growth managers assign leads, mark brands "do not contact" and export.
 */
@ApiTags("leads")
@Controller("v1")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class LeadsController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get("leads")
  @ApiOperation({ operationId: "listLeads", summary: "Leads with their latest fit scores, filtered, sorted and paged" })
  @ApiQuery({ name: "country", required: false, enum: COUNTRIES })
  @ApiQuery({ name: "offer", required: false, enum: OFFERS, description: "Recommended offer" })
  @ApiQuery({ name: "tier", required: false, enum: TIERS })
  @ApiQuery({ name: "status", required: false, enum: STATUSES })
  @ApiQuery({ name: "q", required: false, description: "Name, domain, city or category contains" })
  @ApiQuery({ name: "sort", required: false, enum: SORTS })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiOkResponse({ type: LeadListResponse })
  async list(@CurrentCaller() { workspaceId }: Caller, @Query() query: unknown): Promise<LeadListResponse> {
    const q = parseQuery(query);
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const { rows, total } = await queryLeads(tx, q);
      return { data: rows, total, limit: q.limit, offset: q.offset };
    });
  }

  @Post("leads/export")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "exportLeads",
    summary: "The filtered leads as CSV, without contact details",
    description: "Takes the same filters as listLeads in the body. Up to 5,000 rows. Recorded in the audit log.",
  })
  @ApiBody({ schema: { type: "object", additionalProperties: true } })
  @ApiOkResponse({ type: ExportResponse })
  async export(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<ExportResponse> {
    const q = { ...parseQuery({ ...(body as object), limit: 500 }), limit: 5000, offset: 0 };
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const { rows } = await queryLeads(tx, q);
      const head = ["Brand", "Domain", "Country", "City", "Category", "Store", "Configurator fit", "3D website fit"];
      head.push("Automation fit", "Recommended", "Tier", "Status", "Owner", "Do not contact", "Added");
      const lines = [
        head,
        ...rows.map((r) => [
          r.name,
          r.domain,
          r.country,
          r.city ?? "",
          r.category ?? "",
          r.platform,
          r.fit.configurator ?? "",
          r.fit.site3d ?? "",
          r.fit.automation ?? "",
          r.recommendedOffer ?? "",
          r.tier ?? "",
          STATUS_WORDS[r.status],
          r.ownerName ?? "",
          r.doNotContact ? "Yes" : "",
          r.addedAt.slice(0, 10),
        ]),
      ].map((cells) => cells.map(csvCell).join(","));
      await recordAudit(tx, {
        workspaceId: caller.workspaceId,
        actorType: "user",
        actorId: caller.userId,
        action: "leads.exported",
        entityType: "lead",
        data: { rows: rows.length, filters: filterNames(q) },
      });
      return { csv: lines.join("\r\n") + "\r\n", rows: rows.length };
    });
  }

  @Post("leads/actions")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "leadAction", summary: "Assign, unassign or mark leads do not contact" })
  @ApiBody({ type: LeadActionBody })
  @ApiOkResponse({ type: LeadActionResponse })
  async act(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<LeadActionResponse> {
    const { leadIds, action } = parseBody(actionSchema, body);
    if (action === "assign_to_me" && caller.devBypass) {
      throw new BadRequestException("Sign in with Google to assign leads to yourself.");
    }
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const found = await tx
        .select({ id: schema.leads.id, companyId: schema.leads.companyId, domain: schema.companies.domain })
        .from(schema.leads)
        .innerJoin(schema.companies, eq(schema.companies.id, schema.leads.companyId))
        .where(inArray(schema.leads.id, leadIds));
      if (found.length !== new Set(leadIds).size) throw new NotFoundException("Some of those leads do not exist.");

      if (action === "do_not_contact") {
        const domains = [...new Set(found.map((f) => f.domain))];
        // Only brands newly added to the list are recorded; marking one twice changes nothing.
        const added = await tx
          .insert(schema.suppressions)
          .values(
            domains.map((value) => ({
              workspaceId: caller.workspaceId,
              kind: "domain" as const,
              value,
              reason: "Marked do not contact from Leads",
            })),
          )
          .onConflictDoNothing()
          .returning({ value: schema.suppressions.value });
        const newDomains = new Set(added.map((a) => a.value.toLowerCase()));
        const companies = new Set(found.filter((f) => newDomains.has(f.domain.toLowerCase())).map((f) => f.companyId));
        for (const companyId of companies) {
          await audit(tx, caller, "company.do_not_contact", "company", companyId);
        }
      } else {
        await tx
          .update(schema.leads)
          .set({ ownerUserId: action === "assign_to_me" ? caller.userId : null, updatedAt: new Date() })
          .where(inArray(schema.leads.id, leadIds));
        for (const f of found)
          await audit(tx, caller, action === "assign_to_me" ? "lead.assigned" : "lead.unassigned", "lead", f.id);
      }
      return { updated: found.length };
    });
  }

  @Post("companies/:id/website-check")
  @HttpCode(202)
  @Roles(...EDITORS)
  @ApiOperation({
    operationId: "requestWebsiteCheck",
    summary: "Ask the crawler to read this brand's website again soon",
    description: "The crawler picks the request up within about five minutes. Asking twice changes nothing.",
  })
  @ApiOkResponse({ type: LeadActionResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async requestWebsiteCheck(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<LeadActionResponse> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const updated = await tx
        .update(schema.companies)
        .set({ crawlRequestedAt: new Date() })
        .where(and(eq(schema.companies.id, id), isNull(schema.companies.crawlRequestedAt)))
        .returning({ id: schema.companies.id });
      if (!updated.length) {
        const [exists] = await tx
          .select({ id: schema.companies.id })
          .from(schema.companies)
          .where(eq(schema.companies.id, id));
        if (!exists) throw new NotFoundException("That brand does not exist.");
        return { updated: 0 };
      }
      await audit(tx, caller, "company.crawl_requested", "company", id);
      return { updated: 1 };
    });
  }

  @Get("companies/:id")
  @ApiOperation({
    operationId: "getCompany",
    summary: "Everything about one brand: facts, leads and scores, people, signals",
  })
  @ApiOkResponse({ type: CompanyDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async company(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<CompanyDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [c] = await tx.select().from(schema.companies).where(eq(schema.companies.id, id));
      if (!c) throw new NotFoundException("That brand does not exist.");

      const leads = await tx
        .select({
          id: schema.leads.id,
          status: schema.leads.status,
          tier: schema.leads.tier,
          recommendedOffer: schema.leads.recommendedOffer,
          icpName: schema.icps.name,
          ownerName: schema.users.name,
          createdAt: schema.leads.createdAt,
        })
        .from(schema.leads)
        .leftJoin(schema.icps, eq(schema.icps.id, schema.leads.icpId))
        .leftJoin(schema.users, eq(schema.users.id, schema.leads.ownerUserId))
        .where(eq(schema.leads.companyId, id))
        .orderBy(asc(schema.leads.createdAt));
      const scores = leads.length
        ? await tx
            .selectDistinctOn([schema.leadScores.leadId, schema.leadScores.offer])
            .from(schema.leadScores)
            .where(
              inArray(
                schema.leadScores.leadId,
                leads.map((l) => l.id),
              ),
            )
            .orderBy(schema.leadScores.leadId, schema.leadScores.offer, desc(schema.leadScores.createdAt))
        : [];
      const contacts = await tx
        .select()
        .from(schema.contacts)
        .where(eq(schema.contacts.companyId, id))
        .orderBy(asc(schema.contacts.name));
      const signals = await tx
        .select()
        .from(schema.signals)
        .where(eq(schema.signals.companyId, id))
        .orderBy(desc(schema.signals.seenAt));
      const [suppressed] = await tx
        .select({ id: schema.suppressions.id, createdAt: schema.suppressions.createdAt })
        .from(schema.suppressions)
        .where(and(eq(schema.suppressions.kind, "domain"), eq(schema.suppressions.value, c.domain)));
      const recommended = leads.find((l) => l.recommendedOffer)?.recommendedOffer ?? null;
      const [service] = recommended
        ? await tx
            .select({ name: schema.services.name, pitch: schema.services.pitch })
            .from(schema.services)
            .where(and(eq(schema.services.offer, recommended), eq(schema.services.active, true)))
            .limit(1)
        : [];
      const entityIds = [id, ...leads.map((l) => l.id)];
      const events = await tx
        .select({ action: schema.auditLog.action, at: schema.auditLog.createdAt })
        .from(schema.auditLog)
        .where(inArray(schema.auditLog.entityId, entityIds))
        .orderBy(desc(schema.auditLog.createdAt))
        .limit(30);

      const viewer = caller.role === "viewer";
      const timeline: EventDto[] = [
        { at: c.createdAt.toISOString(), text: `Added from ${sourceWords(c.source)}` },
        ...(signals.length
          ? [
              {
                at: signals[0]!.seenAt.toISOString(),
                text: `${signals.length} signal${signals.length === 1 ? "" : "s"} found, newest this day`,
              },
            ]
          : []),
        // Scores from before scoring was audited (sample data) still show once.
        ...(events.some((e) => e.action === "lead.scored")
          ? []
          : scores
              .slice()
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
              .slice(0, 1)
              .map((s) => ({ at: s.createdAt.toISOString(), text: "Fit scores updated" }))),
        ...events.map((e) => ({ at: e.at.toISOString(), text: EVENT_WORDS[e.action] ?? e.action })),
      ].sort((a, b) => b.at.localeCompare(a.at));

      return {
        id: c.id,
        name: c.name,
        domain: c.domain,
        country: c.country,
        city: c.city,
        category: c.category,
        platform: c.platform,
        skuCount: c.skuCount,
        variantsPerProduct: c.variantsPerProduct,
        typicalOrderValue: c.typicalOrderValue,
        currency: c.currency,
        monthlyOrdersEstimate: c.monthlyOrdersEstimate,
        employeesRange: c.employeesRange,
        marketplaces: c.marketplaces,
        hasArViewer: c.hasArViewer,
        offersCod: c.offersCod,
        hasWhatsapp: c.hasWhatsapp,
        source: c.source,
        doNotContact: Boolean(suppressed),
        addedAt: c.createdAt.toISOString(),
        websiteCheck: {
          checkedAt: c.crawledAt?.toISOString() ?? null,
          status: c.crawlStatus,
          note: c.crawlNote,
          requested: c.crawlRequestedAt != null,
        },
        research: {
          summary: c.researchSummary,
          researchedAt: c.researchedAt?.toISOString() ?? null,
          status: c.researchStatus,
          model: c.researchModel,
        },
        leads: leads.map((l) => ({
          id: l.id,
          icpName: l.icpName,
          status: l.status,
          tier: l.tier,
          recommendedOffer: l.recommendedOffer,
          ownerName: l.ownerName,
          scores: scores
            .filter((s) => s.leadId === l.id)
            .map((s) => ({
              offer: s.offer,
              score: s.score,
              reasons: s.reasons.map((r) => r.text),
              modelVersion: s.modelVersion,
              scoredAt: s.createdAt.toISOString(),
            })),
        })),
        contacts: contacts.map((p) => ({
          id: p.id,
          name: p.name,
          title: p.title,
          email: p.email ? (viewer ? maskEmail(p.email) : p.email) : null,
          emailStatus: p.emailStatus,
          lawfulBasis: p.lawfulBasis,
          basisNote: p.basisNote,
          source: p.source,
        })),
        signals: signals.map((g) => ({
          id: g.id,
          label: g.label,
          detail: g.detail,
          sourceUrl: g.sourceUrl,
          seenAt: g.seenAt.toISOString(),
          supports: g.supports,
          origin: g.origin,
        })),
        pitch: recommended && service ? { offer: recommended, serviceName: service.name, pitch: service.pitch } : null,
        timeline,
      };
    });
  }
}

const EVENT_WORDS: Record<string, string> = {
  "company.crawled": "Website checked by the crawler",
  "company.researched": "Researched by the research agent",
  "lead.scored": "Scored for fit: tier and recommended offer updated",
  "company.crawl_requested": "Website check asked for",
  "lead.assigned": "Lead assigned to a teammate",
  "lead.unassigned": "Lead unassigned",
  "company.do_not_contact": "Marked do not contact",
};

function sourceWords(source: string) {
  if (source === "sample") return "the sample data";
  if (source.startsWith("csv:")) return `the file ${source.slice(4)}`;
  return source === "apollo" ? "Apollo" : source === "crawler" ? "the crawler" : "manual entry";
}

function parseQuery(query: unknown): ListQuery {
  const r = listSchema.safeParse(query ?? {});
  if (!r.success) {
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join(".") || "query"}: ${i.message}`).join("; "));
  }
  return r.data;
}

function filterNames(q: ListQuery) {
  return Object.fromEntries(
    (["country", "offer", "tier", "status", "q"] as const)
      .filter((k) => q[k])
      .map((k) => [k, k === "q" ? "text" : q[k]]),
  );
}

function csvCell(v: string | number) {
  const s = String(v);
  // A leading = + - @ makes spreadsheets run the cell as a formula; prefix it so it stays text.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The lead list query. Latest score per lead and offer; fit sort uses the recommended offer's score. */
async function queryLeads(tx: Transaction, q: ListQuery): Promise<{ rows: LeadRowDto[]; total: number }> {
  const where: SQL[] = [];
  if (q.country) where.push(sql`c.country = ${q.country}`);
  if (q.offer) where.push(sql`l.recommended_offer = ${q.offer}`);
  if (q.tier) where.push(sql`l.tier = ${q.tier}`);
  if (q.status) where.push(sql`l.status = ${q.status}`);
  if (q.q) {
    const like = `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where.push(
      sql`(c.name ilike ${like} or c.domain ilike ${like} or c.city ilike ${like} or c.category ilike ${like})`,
    );
  }
  const whereSql = where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``;
  const order =
    q.sort === "name"
      ? sql`c.name asc, l.id`
      : q.sort === "newest"
        ? sql`l.created_at desc, l.id`
        : sql`fit_recommended desc nulls last, c.name asc, l.id`;

  const result = await tx.execute<{
    id: string;
    company_id: string;
    name: string;
    domain: string;
    country: LeadRowDto["country"];
    city: string | null;
    category: string | null;
    platform: LeadRowDto["platform"];
    fit_configurator: number | null;
    fit_site3d: number | null;
    fit_automation: number | null;
    recommended_offer: Offer | null;
    tier: LeadRowDto["tier"];
    status: LeadRowDto["status"];
    owner_user_id: string | null;
    owner_name: string | null;
    do_not_contact: boolean;
    added_at: string;
    total: string;
  }>(sql`
    with latest as (
      select distinct on (lead_id, offer) lead_id, offer, score
      from lead_scores
      order by lead_id, offer, created_at desc
    ),
    fit as (
      select lead_id,
        max(score) filter (where offer = 'configurator') as fit_configurator,
        max(score) filter (where offer = 'site3d') as fit_site3d,
        max(score) filter (where offer = 'automation') as fit_automation
      from latest group by lead_id
    )
    select l.id, c.id as company_id, c.name, c.domain::text as domain, c.country, c.city, c.category, c.platform,
      f.fit_configurator, f.fit_site3d, f.fit_automation, l.recommended_offer, l.tier, l.status,
      l.owner_user_id, u.name as owner_name,
      exists (select 1 from suppressions s where s.kind = 'domain' and s.value = c.domain) as do_not_contact,
      l.created_at as added_at,
      case l.recommended_offer
        when 'configurator' then f.fit_configurator
        when 'site3d' then f.fit_site3d
        when 'automation' then f.fit_automation
      end as fit_recommended,
      count(*) over () as total
    from leads l
    join companies c on c.id = l.company_id
    left join fit f on f.lead_id = l.id
    left join users u on u.id = l.owner_user_id
    ${whereSql}
    order by ${order}
    limit ${q.limit} offset ${q.offset}
  `);
  const rows = [...result];
  let total = rows[0] ? Number(rows[0].total) : 0;
  if (!rows.length && q.offset > 0) {
    // Past the last page: count without paging.
    const [counted] = await tx.execute<{ n: string }>(
      sql`select count(*) as n from leads l join companies c on c.id = l.company_id ${whereSql}`,
    );
    total = Number(counted?.n ?? 0);
  }
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      companyId: r.company_id,
      name: r.name,
      domain: r.domain,
      country: r.country,
      city: r.city,
      category: r.category,
      platform: r.platform,
      fit: { configurator: r.fit_configurator, site3d: r.fit_site3d, automation: r.fit_automation },
      recommendedOffer: r.recommended_offer,
      tier: r.tier,
      status: r.status,
      ownerUserId: r.owner_user_id,
      ownerName: r.owner_name,
      doNotContact: r.do_not_contact,
      addedAt: new Date(r.added_at).toISOString(),
    })),
  };
}

function audit(tx: Transaction, caller: Caller, action: string, entityType: string, entityId: string) {
  return recordAudit(tx, {
    workspaceId: caller.workspaceId,
    actorType: "user",
    actorId: caller.userId,
    action,
    entityType,
    entityId,
  });
}
