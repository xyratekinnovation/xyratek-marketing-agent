import {
  BadRequestException,
  ConflictException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  ServiceUnavailableException,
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
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import {
  type Database,
  decryptSecret,
  encryptSecret,
  recordAudit,
  schema,
  type Transaction,
  withWorkspace,
} from "@xyratek/db";
import { and, asc, count, eq, gt, isNotNull } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";
import { env } from "../env.js";
import { authUrl, exchangeCode, GoogleRefused, readState, revoke, signState } from "./google.js";

class MailboxDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() email: string;
  @ApiProperty() displayName: string;
  @ApiProperty({ enum: ["connected", "error"] }) status: string;
  @ApiProperty({ description: "First emails a day from this mailbox." }) dailyLimit: number;
  @ApiProperty({ description: "First emails sent in the last 24 hours." }) sent24h: number;
  @ApiProperty({ type: String, format: "date-time", nullable: true }) lastSentAt: string | null;
  @ApiProperty({ type: String, nullable: true }) lastError: string | null;
  @ApiProperty({ type: String, nullable: true }) connectedByName: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true, description: "A test email was asked for." })
  testRequestedAt: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true, description: "The last test email went out." })
  testSentAt: string | null;
  @ApiProperty({ format: "date-time" }) createdAt: string;
}

class MailboxesDto {
  @ApiProperty({ type: [MailboxDto] }) data: MailboxDto[];
  @ApiProperty({
    description: "The mailbox Google client and MAILBOX_TOKEN_KEY are set, so a mailbox can be connected.",
  })
  canConnect: boolean;
  @ApiProperty({ type: String, nullable: true, description: "What is missing, in words, when canConnect is false." })
  missing: string | null;
  @ApiProperty({ description: "SENDING_DAILY_LIMIT: no mailbox sends more than this." }) workspaceLimit: number;
}

class ConnectUrlBody {
  @ApiProperty({ description: "Where Google sends the person back: the web app's /mailboxes/callback." })
  redirectUri: string;
}

class ConnectUrlDto {
  @ApiProperty() url: string;
}

class CompleteBody {
  @ApiProperty() code: string;
  @ApiProperty() state: string;
  @ApiProperty() redirectUri: string;
}

class ConnectedDto {
  @ApiProperty() email: string;
}

class MailboxPatchBody {
  @ApiProperty({ description: "1 to 50 first emails a day." }) dailyLimit: number;
}

class MailboxOkDto {
  @ApiProperty() ok: boolean;
}

const connectSchema = z.strictObject({ redirectUri: z.url() });
const completeSchema = z.strictObject({
  code: z.string().min(10).max(2000),
  state: z.string().min(10).max(2000),
  redirectUri: z.url(),
});
const patchSchema = z.strictObject({ dailyLimit: z.number().int().min(1).max(50) });

/**
 * Mailboxes emails are sent from. An admin connects one with Google sign-in; Google's long-term token is
 * stored encrypted and never leaves the server. Everyone sees the list; only admins connect, change or remove.
 */
@ApiTags("mailboxes")
@Controller("v1/mailboxes")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class MailboxesController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get()
  @ApiOperation({ operationId: "listMailboxes", summary: "Connected mailboxes and whether one can be connected" })
  @ApiOkResponse({ type: MailboxesDto })
  async list(@CurrentCaller() { workspaceId }: Caller): Promise<MailboxesDto> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const rows = await tx
        .select({ m: schema.mailboxes, byName: schema.users.name })
        .from(schema.mailboxes)
        .leftJoin(schema.users, eq(schema.users.id, schema.mailboxes.connectedByUserId))
        .orderBy(asc(schema.mailboxes.createdAt));
      const since = new Date(Date.now() - 24 * 3600_000);
      const data: MailboxDto[] = [];
      for (const { m, byName } of rows) {
        const [{ n } = { n: 0 }] = await tx
          .select({ n: count() })
          .from(schema.messages)
          .where(
            and(
              eq(schema.messages.mailboxId, m.id),
              eq(schema.messages.step, 0),
              isNotNull(schema.messages.sentAt),
              gt(schema.messages.sentAt, since),
            ),
          );
        data.push({
          id: m.id,
          email: m.email,
          displayName: m.displayName,
          status: m.status,
          dailyLimit: m.dailyLimit,
          sent24h: n,
          lastSentAt: m.lastSentAt?.toISOString() ?? null,
          lastError: m.lastError,
          connectedByName: byName,
          testRequestedAt: m.testRequestedAt?.toISOString() ?? null,
          testSentAt: m.testSentAt?.toISOString() ?? null,
          createdAt: m.createdAt.toISOString(),
        });
      }
      const missing = missingSetup();
      return { data, canConnect: !missing, missing, workspaceLimit: env.SENDING_DAILY_LIMIT };
    });
  }

  @Post("connect-url")
  @HttpCode(200)
  @Roles("admin")
  @ApiOperation({ operationId: "mailboxConnectUrl", summary: "The Google sign-in link that connects a mailbox" })
  @ApiBody({ type: ConnectUrlBody })
  @ApiOkResponse({ type: ConnectUrlDto })
  connectUrl(@CurrentCaller() caller: Caller, @Body() body: unknown): ConnectUrlDto {
    const { redirectUri } = parseBody(connectSchema, body);
    const { clientId, key } = setup();
    checkRedirect(redirectUri);
    const state = signState({ workspaceId: caller.workspaceId, userId: caller.userId }, key);
    return { url: authUrl({ clientId, redirectUri, state }) };
  }

  @Post("complete")
  @HttpCode(200)
  @Roles("admin")
  @ApiOperation({
    operationId: "completeMailboxConnect",
    summary: "Finish connecting: exchange Google's code and store the mailbox",
  })
  @ApiBody({ type: CompleteBody })
  @ApiOkResponse({ type: ConnectedDto })
  async complete(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<ConnectedDto> {
    const b = parseBody(completeSchema, body);
    const { clientId, clientSecret, key } = setup();
    checkRedirect(b.redirectUri);
    const state = readState(b.state, key);
    if (!state) throw new BadRequestException("The connection link has expired. Start again from Settings.");
    if (state.workspaceId !== caller.workspaceId || state.userId !== caller.userId) {
      throw new ForbiddenException("Finish the connection as the person who started it, in the same workspace.");
    }
    let account: Awaited<ReturnType<typeof exchangeCode>>;
    try {
      account = await exchangeCode({ clientId, clientSecret, code: b.code, redirectUri: b.redirectUri });
    } catch (err) {
      if (err instanceof GoogleRefused) throw new BadRequestException(err.message);
      throw new ServiceUnavailableException("Google could not be reached. Try again in a moment.");
    }
    const sealed = encryptSecret(account.refreshToken, key);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      await tx
        .insert(schema.mailboxes)
        .values({
          workspaceId: caller.workspaceId,
          email: account.email,
          displayName: account.name,
          refreshTokenEnc: sealed,
          dailyLimit: Math.min(15, env.SENDING_DAILY_LIMIT),
          connectedByUserId: caller.devBypass ? null : caller.userId,
        })
        .onConflictDoUpdate({
          target: [schema.mailboxes.workspaceId, schema.mailboxes.email],
          set: {
            refreshTokenEnc: sealed,
            displayName: account.name,
            status: "connected",
            lastError: null,
            updatedAt: new Date(),
          },
        });
      await audit(tx, caller, "mailbox.connected", {});
      return { email: account.email };
    });
  }

  @Patch(":id")
  @Roles("admin")
  @ApiOperation({ operationId: "updateMailbox", summary: "Change a mailbox's daily limit" })
  @ApiBody({ type: MailboxPatchBody })
  @ApiOkResponse({ type: MailboxOkDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async update(
    @CurrentCaller() caller: Caller,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<MailboxOkDto> {
    const { dailyLimit } = parseBody(patchSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const done = await tx
        .update(schema.mailboxes)
        .set({ dailyLimit, updatedAt: new Date() })
        .where(eq(schema.mailboxes.id, id))
        .returning({ id: schema.mailboxes.id });
      if (!done.length) throw new NotFoundException("That mailbox does not exist.");
      await audit(tx, caller, "mailbox.limit_changed", { dailyLimit });
      return { ok: true };
    });
  }

  @Post(":id/test")
  @HttpCode(200)
  @Roles("admin")
  @ApiOperation({
    operationId: "testMailbox",
    summary: "Send a test email from the mailbox to itself (within a minute; never to anyone else)",
  })
  @ApiOkResponse({ type: MailboxOkDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async test(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<MailboxOkDto> {
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [m] = await tx.select().from(schema.mailboxes).where(eq(schema.mailboxes.id, id));
      if (!m) throw new NotFoundException("That mailbox does not exist.");
      if (m.status !== "connected") throw new ConflictException("Reconnect the mailbox first.");
      await tx
        .update(schema.mailboxes)
        .set({ testRequestedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.mailboxes.id, id));
      await audit(tx, caller, "mailbox.test_requested", {});
      return { ok: true };
    });
  }

  @Delete(":id")
  @Roles("admin")
  @ApiOperation({ operationId: "removeMailbox", summary: "Disconnect a mailbox and ask Google to forget the access" })
  @ApiOkResponse({ type: MailboxOkDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async remove(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<MailboxOkDto> {
    const sealed = await withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [m] = await tx.delete(schema.mailboxes).where(eq(schema.mailboxes.id, id)).returning();
      if (!m) throw new NotFoundException("That mailbox does not exist.");
      await audit(tx, caller, "mailbox.removed", {});
      return m.refreshTokenEnc;
    });
    if (env.MAILBOX_TOKEN_KEY) {
      try {
        await revoke(decryptSecret(sealed, env.MAILBOX_TOKEN_KEY));
      } catch {
        // The mailbox is gone either way; the person can also remove access in their Google account.
      }
    }
    return { ok: true };
  }
}

/** What is missing before a mailbox can be connected, in words; null when nothing is. */
function missingSetup(): string | null {
  const missing = [
    !env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET ? "GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET" : null,
    !env.MAILBOX_TOKEN_KEY ? "MAILBOX_TOKEN_KEY" : null,
  ].filter(Boolean);
  return missing.length ? `Set ${missing.join(" and ")} in .env, then restart.` : null;
}

function setup() {
  const missing = missingSetup();
  if (missing) throw new ServiceUnavailableException(missing);
  return { clientId: env.GMAIL_CLIENT_ID!, clientSecret: env.GMAIL_CLIENT_SECRET!, key: env.MAILBOX_TOKEN_KEY! };
}

/** Google may only send people back to our own web app, never to a page named in a request. */
function checkRedirect(uri: string) {
  const u = new URL(uri);
  if (!env.CORS_ORIGINS.includes(u.origin) || u.pathname !== "/mailboxes/callback") {
    throw new BadRequestException("redirectUri: must be this app's /mailboxes/callback.");
  }
}

const audit = (tx: Transaction, caller: Caller, action: string, data: Record<string, unknown>) =>
  recordAudit(tx, {
    workspaceId: caller.workspaceId,
    actorType: "user",
    actorId: caller.userId,
    action,
    entityType: "workspace",
    entityId: caller.workspaceId,
    data,
  });
