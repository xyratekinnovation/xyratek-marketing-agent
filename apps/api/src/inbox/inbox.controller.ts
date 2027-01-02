import {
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
import { type Database, recordAudit, schema, type Transaction, withWorkspace } from "@xyratek/db";
import { and, count, desc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";

const READERS = ["admin", "growth_manager", "reviewer"] as const;
const KINDS = ["reply", "auto_reply", "bounce", "opt_out"] as const;
const SORTS = ["interested", "later", "not_interested", "wrong_person", "opt_out"] as const;
const SHOWS = ["to_sort", "interested", "later", "closed", "automatic", "all"] as const;

class InboxItemDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ enum: KINDS }) kind: (typeof KINDS)[number];
  @ApiProperty({ enum: SORTS, nullable: true, type: String }) sortedAs: (typeof SORTS)[number] | null;
  @ApiProperty({ format: "uuid" }) companyId: string;
  @ApiProperty() brand: string;
  @ApiProperty({ format: "uuid" }) campaignId: string;
  @ApiProperty() campaignName: string;
  @ApiProperty({ type: String, nullable: true }) contactName: string | null;
  @ApiProperty({ type: String, nullable: true }) contactTitle: string | null;
  @ApiProperty() fromEmail: string;
  @ApiProperty() subject: string;
  @ApiProperty({ description: "What they wrote, without our quoted email." }) bodyText: string;
  @ApiProperty({ description: "Our email they answered." }) ourSubject: string;
  @ApiProperty() ourBody: string;
  @ApiProperty({ description: "Which email in the sequence: 0 is the first." }) ourStep: number;
  @ApiProperty({ description: "Gmail's thread id, to open the conversation in Gmail." }) threadId: string;
  @ApiProperty({ type: String, nullable: true, description: "The mailbox it arrived in." }) mailbox: string | null;
  @ApiProperty({ format: "date-time" }) receivedAt: string;
  @ApiProperty({ type: String, nullable: true }) sortedByName: string | null;
}

class InboxDto {
  @ApiProperty({ type: [InboxItemDto], description: "Newest first, up to 100." }) data: InboxItemDto[];
  @ApiProperty({ description: "Replies waiting to be sorted." }) toSort: number;
}

class InboxCountDto {
  @ApiProperty({ description: "Replies waiting to be sorted (for the menu badge)." }) toSort: number;
}

class SortBody {
  @ApiProperty({ enum: SORTS }) as: string;
}

class SortResultDto {
  @ApiProperty({ enum: SORTS }) sortedAs: string;
}

const querySchema = z.object({ show: z.enum(SHOWS).default("to_sort") });
const sortSchema = z.strictObject({ as: z.enum(SORTS) });

/** Replies to sort: real replies nobody has sorted yet. */
const toSort = () => and(eq(schema.replies.kind, "reply"), isNull(schema.replies.sortedAs));

const SHOW_WHERE: Record<(typeof SHOWS)[number], () => SQL | undefined> = {
  to_sort: toSort,
  interested: () => eq(schema.replies.sortedAs, "interested"),
  later: () => eq(schema.replies.sortedAs, "later"),
  closed: () => and(eq(schema.replies.kind, "reply"), eq(schema.replies.sortedAs, "not_interested")),
  /** Handled by the rules: bounces, opt-outs and out-of-office answers. */
  automatic: () => inArray(schema.replies.kind, ["auto_reply", "bounce", "opt_out"]),
  all: () => undefined,
};

/**
 * The Inbox: what came back in the threads we started. Fixed rules already handled bounces, out-of-office
 * answers and opt-outs; people sort the real replies. Replies hold people's details, so only reviewers,
 * growth managers and admins read them; everyone sees how many wait.
 */
@ApiTags("inbox")
@Controller("v1")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class InboxController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get("inbox")
  @Roles(...READERS)
  @ApiOperation({ operationId: "inbox", summary: "Replies, newest first" })
  @ApiQuery({ name: "show", required: false, enum: SHOWS })
  @ApiOkResponse({ type: InboxDto })
  async list(@CurrentCaller() { workspaceId }: Caller, @Query() query: unknown): Promise<InboxDto> {
    const { show } = parseBody(querySchema, query);
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const rows = await tx
        .select({
          r: schema.replies,
          brand: schema.companies.name,
          campaignId: schema.campaigns.id,
          campaignName: schema.campaigns.name,
          contactName: schema.contacts.name,
          contactTitle: schema.contacts.title,
          ourSubject: schema.messages.subject,
          ourBody: schema.messages.body,
          ourStep: schema.messages.step,
          mailbox: schema.mailboxes.email,
          sortedByName: schema.users.name,
        })
        .from(schema.replies)
        .innerJoin(schema.messages, eq(schema.messages.id, schema.replies.messageId))
        .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.messages.campaignId))
        .innerJoin(schema.companies, eq(schema.companies.id, schema.replies.companyId))
        .leftJoin(schema.contacts, eq(schema.contacts.id, schema.replies.contactId))
        .leftJoin(schema.mailboxes, eq(schema.mailboxes.id, schema.replies.mailboxId))
        .leftJoin(schema.users, eq(schema.users.id, schema.replies.sortedByUserId))
        .where(SHOW_WHERE[show]())
        .orderBy(desc(schema.replies.receivedAt))
        .limit(100);
      return {
        toSort: await countToSort(tx),
        data: rows.map((x) => ({
          id: x.r.id,
          kind: x.r.kind,
          sortedAs: x.r.sortedAs,
          companyId: x.r.companyId,
          brand: x.brand,
          campaignId: x.campaignId,
          campaignName: x.campaignName,
          contactName: x.contactName,
          contactTitle: x.contactTitle,
          fromEmail: x.r.fromEmail,
          subject: x.r.subject,
          bodyText: x.r.bodyText,
          ourSubject: x.ourSubject,
          ourBody: x.ourBody,
          ourStep: x.ourStep,
          threadId: x.r.providerThreadId,
          mailbox: x.mailbox,
          receivedAt: x.r.receivedAt.toISOString(),
          sortedByName: x.sortedByName,
        })),
      };
    });
  }

  @Get("inbox/count")
  @ApiOperation({ operationId: "inboxCount", summary: "Replies waiting to be sorted" })
  @ApiOkResponse({ type: InboxCountDto })
  async count(@CurrentCaller() { workspaceId }: Caller): Promise<InboxCountDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => ({ toSort: await countToSort(tx) }));
  }

  @Post("replies/:id/sort")
  @HttpCode(200)
  @Roles(...READERS)
  @ApiOperation({
    operationId: "sortReply",
    summary: "Sort a reply: interested, later, not interested, wrong person or opt out",
    description:
      "Not interested closes the lead; opt out also puts the address on the do-not-contact list. A reply can be sorted again to correct it.",
  })
  @ApiBody({ type: SortBody })
  @ApiOkResponse({ type: SortResultDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async sort(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<SortResultDto> {
    const { as } = parseBody(sortSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [r] = await tx.select().from(schema.replies).where(eq(schema.replies.id, id));
      if (!r) throw new NotFoundException("That reply does not exist.");
      await tx
        .update(schema.replies)
        .set({ sortedAs: as, sortedByUserId: caller.devBypass ? null : caller.userId, sortedAt: new Date() })
        .where(eq(schema.replies.id, id));
      const [m] = await tx
        .select({ campaignLeadId: schema.messages.campaignLeadId, campaignId: schema.messages.campaignId })
        .from(schema.messages)
        .where(eq(schema.messages.id, r.messageId));
      const [cl] = m
        ? await tx
            .select({ leadId: schema.campaignLeads.leadId })
            .from(schema.campaignLeads)
            .where(eq(schema.campaignLeads.id, m.campaignLeadId))
        : [];
      if (cl) {
        await tx
          .update(schema.leads)
          .set({ status: as === "not_interested" || as === "opt_out" ? "closed" : "replied", updatedAt: new Date() })
          .where(eq(schema.leads.id, cl.leadId));
      }
      if (as === "opt_out" && r.contactId) {
        const [p] = await tx
          .select({ email: schema.contacts.email })
          .from(schema.contacts)
          .where(eq(schema.contacts.id, r.contactId));
        if (p?.email) {
          await tx
            .insert(schema.suppressions)
            .values({
              workspaceId: caller.workspaceId,
              kind: "email",
              value: p.email,
              reason: "Asked not to be emailed (sorted in the Inbox)",
            })
            .onConflictDoNothing();
        }
      }
      await recordAudit(tx, {
        workspaceId: caller.workspaceId,
        actorType: "user",
        actorId: caller.userId,
        action: "reply.sorted",
        entityType: "company",
        entityId: r.companyId,
        data: { as, campaignId: m?.campaignId },
      });
      return { sortedAs: as };
    });
  }
}

async function countToSort(tx: Transaction): Promise<number> {
  const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(schema.replies).where(toSort());
  return n;
}
