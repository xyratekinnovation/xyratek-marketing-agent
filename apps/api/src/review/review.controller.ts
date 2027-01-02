import {
  BadRequestException,
  Body,
  ConflictException,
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
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import {
  type CampaignStep,
  type Database,
  OPT_OUT_LINE,
  recordAudit,
  schema,
  tierFor,
  type Transaction,
  withWorkspace,
} from "@xyratek/db";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";

const REVIEWERS = ["admin", "growth_manager", "reviewer"] as const;
const REASONS = ["wrong_facts", "wrong_person", "tone", "not_a_fit", "do_not_contact", "other"] as const;
const OFFERS = ["configurator", "site3d", "automation"] as const;
const COUNTRIES = ["IN", "AE", "GB"] as const;
const TIERS = ["A", "B", "C"] as const;

class ReviewCheckDto {
  @ApiProperty() ok: boolean;
  @ApiProperty({ description: "What was checked, in words." }) label: string;
}

class ReviewCitationDto {
  @ApiProperty() label: string;
  @ApiProperty() sourceUrl: string;
}

class ReviewContactDto {
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) title: string | null;
  @ApiProperty() email: string;
}

class ReviewItemDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ format: "uuid" }) campaignId: string;
  @ApiProperty() campaignName: string;
  @ApiProperty({ enum: OFFERS }) offer: (typeof OFFERS)[number];
  @ApiProperty({ description: "0 is the first email." }) step: number;
  @ApiProperty({ description: "What this step is for." }) stepGoal: string;
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() brand: string;
  @ApiProperty() domain: string;
  @ApiProperty({ enum: COUNTRIES }) country: (typeof COUNTRIES)[number];
  @ApiProperty({ type: String, nullable: true }) category: string | null;
  @ApiProperty() score: number;
  @ApiProperty({ enum: TIERS }) tier: (typeof TIERS)[number];
  @ApiProperty({ type: String, nullable: true, description: "The strategist's angle." }) angle: string | null;
  @ApiProperty({ type: ReviewContactDto, nullable: true }) contact: ReviewContactDto | null;
  @ApiProperty() subject: string;
  @ApiProperty() body: string;
  @ApiProperty({ type: [ReviewCitationDto] }) citations: ReviewCitationDto[];
  @ApiProperty({ type: [String] }) warnings: string[];
  @ApiProperty({ type: [ReviewCheckDto], description: "Contact and compliance checks." }) checks: ReviewCheckDto[];
  @ApiProperty() model: string;
  @ApiProperty({ format: "date-time" }) createdAt: string;
}

class ReviewQueueDto {
  @ApiProperty({ type: [ReviewItemDto], description: "Up to 50, in contact order." }) data: ReviewItemDto[];
  @ApiProperty({ description: "All emails waiting, across the filter." }) total: number;
}

class ReviewCountDto {
  @ApiProperty({ description: "Emails waiting for review." }) waiting: number;
}

class ApproveBody {
  @ApiPropertyOptional({ description: "Edited subject; leave out to keep it." }) subject?: string;
  @ApiPropertyOptional({ description: "Edited body; must keep the opt-out line." }) body?: string;
}

class RejectBody {
  @ApiProperty({ enum: REASONS }) reason: string;
  @ApiPropertyOptional({ description: "Optional, up to 500 characters." }) note?: string;
}

class ReviewResultDto {
  @ApiProperty() status: string;
}

const approveSchema = z.strictObject({
  subject: z.string().trim().min(3).max(150).optional(),
  body: z.string().trim().min(20).max(5000).optional(),
});
const rejectSchema = z.strictObject({
  reason: z.enum(REASONS),
  note: z.string().trim().max(500).optional(),
});
const queueSchema = z.object({
  campaignId: z.uuid().optional(),
});

/**
 * The review queue: every email the drafting agent writes waits here for a person. Approve (with or without
 * edits), reject with a reason, ask for a new draft, or reopen an approved email that has not been sent.
 * Nothing reaches a prospect without this (AGENTS.md rule 5). Reviewers, growth managers and admins.
 */
@ApiTags("review")
@Controller("v1/review")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class ReviewController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get()
  @Roles(...REVIEWERS)
  @ApiOperation({ operationId: "reviewQueue", summary: "Emails waiting for review, in contact order" })
  @ApiQuery({ name: "campaignId", required: false })
  @ApiOkResponse({ type: ReviewQueueDto })
  async queue(@CurrentCaller() { workspaceId }: Caller, @Query() query: unknown): Promise<ReviewQueueDto> {
    const q = parseBody(queueSchema, query);
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const where = and(waiting(), q.campaignId ? eq(schema.messages.campaignId, q.campaignId) : undefined);
      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(schema.messages)
        .innerJoin(schema.campaignLeads, eq(schema.campaignLeads.id, schema.messages.campaignLeadId))
        .where(where);
      const rows = await tx
        .select({
          m: schema.messages,
          campaignName: schema.campaigns.name,
          offer: schema.campaigns.offer,
          steps: schema.campaigns.steps,
          score: schema.campaignLeads.score,
          angle: schema.campaignLeads.angle,
          brand: schema.companies.name,
          domain: schema.companies.domain,
          country: schema.companies.country,
          category: schema.companies.category,
          contact: schema.contacts,
          suppressed: sql<boolean>`exists (
            select 1 from suppressions s
            where (s.kind = 'email' and s.value = ${schema.contacts.email})
               or (s.kind = 'domain' and s.value = ${schema.companies.domain}))`,
        })
        .from(schema.messages)
        .innerJoin(schema.campaignLeads, eq(schema.campaignLeads.id, schema.messages.campaignLeadId))
        .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.messages.campaignId))
        .innerJoin(schema.companies, eq(schema.companies.id, schema.messages.companyId))
        .leftJoin(schema.contacts, eq(schema.contacts.id, schema.messages.contactId))
        .where(where)
        .orderBy(
          asc(schema.campaigns.createdAt),
          asc(schema.messages.step),
          asc(schema.campaignLeads.position),
          asc(schema.messages.id),
        )
        .limit(50);
      return {
        total,
        data: rows.map((r) => ({
          id: r.m.id,
          campaignId: r.m.campaignId,
          campaignName: r.campaignName,
          offer: r.offer,
          step: r.m.step,
          stepGoal: (r.steps as CampaignStep[])[r.m.step]?.goal ?? "",
          companyId: r.m.companyId,
          brand: r.brand,
          domain: r.domain,
          country: r.country,
          category: r.category,
          score: r.score,
          tier: tierFor(r.score),
          angle: r.angle,
          contact: r.contact?.email ? { name: r.contact.name, title: r.contact.title, email: r.contact.email } : null,
          subject: r.m.subject,
          body: r.m.body,
          citations: r.m.citations.map((c) => ({ label: c.label, sourceUrl: c.sourceUrl })),
          warnings: r.m.warnings,
          checks: checksFor(r.contact, r.suppressed, r.m.body),
          model: r.m.model,
          createdAt: r.m.createdAt.toISOString(),
        })),
      };
    });
  }

  @Get("count")
  @ApiOperation({ operationId: "reviewCount", summary: "How many emails wait for review (for the menu badge)" })
  @ApiOkResponse({ type: ReviewCountDto })
  async count(@CurrentCaller() { workspaceId }: Caller): Promise<ReviewCountDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const [{ waiting: n } = { waiting: 0 }] = await tx
        .select({ waiting: count() })
        .from(schema.messages)
        .innerJoin(schema.campaignLeads, eq(schema.campaignLeads.id, schema.messages.campaignLeadId))
        .where(waiting());
      return { waiting: n };
    });
  }
}

@ApiTags("review")
@Controller("v1/messages")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
export class MessagesController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Post(":id/approve")
  @HttpCode(200)
  @Roles(...REVIEWERS)
  @ApiOperation({
    operationId: "approveMessage",
    summary: "Approve an email, optionally with an edited subject or body",
    description: "It then waits for sending (PR 23) and the compliance gate; it is not sent at once.",
  })
  @ApiBody({ type: ApproveBody })
  @ApiOkResponse({ type: ReviewResultDto })
  async approve(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<ReviewResultDto> {
    const b = parseBody(approveSchema, body ?? {});
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const m = await reviewable(tx, id);
      const subject = b.subject ?? m.subject;
      const text = b.body?.replace(/\r\n/g, "\n") ?? m.body;
      // An approved email is final text: no placeholder, known or not, may be left in it.
      const left = [...new Set([...`${subject}\n${text}`.matchAll(/\{([^{}\s]*)\}/g)].map((x) => x[1]!))];
      if (left.length) {
        throw new BadRequestException(`Fill in or remove ${left.map((p) => `{${p}}`).join(", ")} before approving.`);
      }
      if (!text.includes(OPT_OUT_LINE)) {
        throw new BadRequestException(`Keep the last line as it is: “${OPT_OUT_LINE}”`);
      }
      const edited = subject !== m.subject || text !== m.body;
      await tx
        .update(schema.messages)
        .set({
          status: "approved",
          subject,
          body: text,
          edited: m.edited || edited,
          reviewedByUserId: caller.devBypass ? null : caller.userId,
          reviewedAt: new Date(),
          reviewReason: null,
          reviewNote: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.messages.id, id));
      const [cl] = await tx
        .select({ leadId: schema.campaignLeads.leadId })
        .from(schema.campaignLeads)
        .where(eq(schema.campaignLeads.id, m.campaignLeadId));
      await tx
        .update(schema.leads)
        .set({ status: "approved", updatedAt: new Date() })
        .where(and(eq(schema.leads.id, cl!.leadId), eq(schema.leads.status, "drafted")));
      await audit(tx, caller, "message.approved", m, { edited, step: m.step });
      return { status: "approved" };
    });
  }

  @Post(":id/reject")
  @HttpCode(200)
  @Roles(...REVIEWERS)
  @ApiOperation({
    operationId: "rejectMessage",
    summary: "Reject an email with a reason",
    description:
      "not_a_fit also takes the brand out of the campaign; do_not_contact also puts its domain on the do-not-contact list. The next brand in line gets drafted instead.",
  })
  @ApiBody({ type: RejectBody })
  @ApiOkResponse({ type: ReviewResultDto })
  async reject(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<ReviewResultDto> {
    const { reason, note } = parseBody(rejectSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const m = await reviewable(tx, id);
      await tx
        .update(schema.messages)
        .set({
          status: "rejected",
          reviewedByUserId: caller.devBypass ? null : caller.userId,
          reviewedAt: new Date(),
          reviewReason: reason,
          reviewNote: note || null,
          updatedAt: new Date(),
        })
        .where(eq(schema.messages.id, id));
      if (reason === "not_a_fit" || reason === "do_not_contact") {
        await tx
          .update(schema.campaignLeads)
          .set({ status: "removed", updatedAt: new Date() })
          .where(eq(schema.campaignLeads.id, m.campaignLeadId));
      }
      if (reason === "do_not_contact") {
        const [c] = await tx
          .select({ domain: schema.companies.domain })
          .from(schema.companies)
          .where(eq(schema.companies.id, m.companyId));
        const added = await tx
          .insert(schema.suppressions)
          .values({
            workspaceId: caller.workspaceId,
            kind: "domain",
            value: c!.domain,
            reason: "Rejected in the review queue: do not contact",
          })
          .onConflictDoNothing()
          .returning({ id: schema.suppressions.id });
        if (added.length) {
          await recordAudit(tx, {
            workspaceId: caller.workspaceId,
            actorType: "user",
            actorId: caller.userId,
            action: "company.do_not_contact",
            entityType: "company",
            entityId: m.companyId,
          });
        }
      }
      // The note may name people: it stays on the email, never in the audit log.
      await audit(tx, caller, "message.rejected", m, { reason, step: m.step });
      return { status: "rejected" };
    });
  }

  @Post(":id/redraft")
  @HttpCode(200)
  @Roles(...REVIEWERS)
  @ApiOperation({
    operationId: "redraftMessage",
    summary: "Throw a draft away so the drafting agent writes a new one (within about two minutes)",
  })
  @ApiOkResponse({ type: ReviewResultDto })
  async redraft(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<ReviewResultDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const m = await reviewable(tx, id);
      await tx.delete(schema.messages).where(eq(schema.messages.id, id));
      await audit(tx, caller, "message.redraft_requested", m, { step: m.step });
      return { status: "redrafting" };
    });
  }

  @Post(":id/reopen")
  @HttpCode(200)
  @Roles(...REVIEWERS)
  @ApiOperation({
    operationId: "reopenMessage",
    summary: "Move an approved or rejected email back to review, if it has not been sent",
  })
  @ApiOkResponse({ type: ReviewResultDto })
  async reopen(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<ReviewResultDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [m] = await tx.select().from(schema.messages).where(eq(schema.messages.id, id));
      if (!m) throw new NotFoundException("That email does not exist.");
      if (!["approved", "rejected"].includes(m.status)) {
        throw new ConflictException("Only approved or rejected emails that have not been sent can be reopened.");
      }
      const [cl] = await tx
        .select({ status: schema.campaignLeads.status })
        .from(schema.campaignLeads)
        .where(eq(schema.campaignLeads.id, m.campaignLeadId));
      if (cl?.status === "removed") {
        throw new ConflictException("The brand was taken out of the campaign. Put it back on the campaign page first.");
      }
      await tx
        .update(schema.messages)
        .set({ status: "drafted", reviewedByUserId: null, reviewedAt: null, reviewReason: null, updatedAt: new Date() })
        .where(eq(schema.messages.id, id));
      await audit(tx, caller, "message.reopened", m, { step: m.step });
      return { status: "drafted" };
    });
  }
}

/** Emails waiting: drafted, for brands still in their campaign (first emails and follow-ups). Needs campaign_leads joined. */
const waiting = () =>
  and(eq(schema.messages.status, "drafted"), inArray(schema.campaignLeads.status, ["planned", "in_sequence"]));

type Message = typeof schema.messages.$inferSelect;

/** The email, if it is still waiting for review. */
async function reviewable(tx: Transaction, id: string): Promise<Message> {
  const [m] = await tx.select().from(schema.messages).where(eq(schema.messages.id, id));
  if (!m) throw new NotFoundException("That email does not exist.");
  if (m.status !== "drafted") throw new ConflictException("Someone has already reviewed this email.");
  const [cl] = await tx
    .select({ status: schema.campaignLeads.status })
    .from(schema.campaignLeads)
    .where(inArray(schema.campaignLeads.id, [m.campaignLeadId]));
  if (cl?.status === "finished")
    throw new ConflictException("The brand replied, bounced or asked to stop: its emails have stopped.");
  if (cl?.status !== "planned" && cl?.status !== "in_sequence")
    throw new ConflictException("The brand was taken out of the campaign.");
  return m;
}

type ContactRow = typeof schema.contacts.$inferSelect | null;

/** What a reviewer should see about the person and the rules, in words. */
function checksFor(contact: ContactRow, suppressed: boolean, body: string): ReviewCheckDto[] {
  if (!contact) return [{ ok: false, label: "No contact: this email cannot be sent." }];
  const basis =
    contact.lawfulBasis === "blocked_consent_required"
      ? { ok: false, label: "Needs consent: this person may not be emailed (for example a UK sole trader)." }
      : {
          ok: true,
          label: `Lawful basis: ${contact.lawfulBasis === "consent" ? "consent" : "legitimate interest"}${
            contact.basisNote ? ` (${contact.basisNote})` : ""
          }`,
        };
  return [
    contact.emailStatus === "valid"
      ? { ok: true, label: "Email verified" }
      : contact.emailStatus === "risky"
        ? { ok: false, label: "Email may bounce (risky). Check it before approving." }
        : { ok: true, label: "Email not verified yet; it is checked again before sending." },
    basis,
    suppressed
      ? { ok: false, label: "On the do-not-contact list: reject this email." }
      : { ok: true, label: "Not on the do-not-contact list" },
    body.includes(OPT_OUT_LINE)
      ? { ok: true, label: "Opt-out line is in place" }
      : { ok: false, label: "The opt-out line is missing." },
  ];
}

async function audit(tx: Transaction, caller: Caller, action: string, m: Message, data: Record<string, unknown>) {
  await recordAudit(tx, {
    workspaceId: caller.workspaceId,
    actorType: "user",
    actorId: caller.userId,
    action,
    entityType: "company",
    entityId: m.companyId,
    data: { campaignId: m.campaignId, ...data },
  });
}
