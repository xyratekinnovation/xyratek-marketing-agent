import {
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
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import { type Database, maskEmail, ROLES, type Role, schema, type Transaction, withWorkspace } from "@xyratek/db";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";

class MemberDto {
  @ApiProperty({ format: "uuid" }) userId: string;
  @ApiProperty() name: string;
  @ApiProperty({ description: "Masked (k•••@example.com) for Viewers, except their own." }) email: string;
  @ApiProperty({ enum: ROLES }) role: Role;
  @ApiProperty() isYou: boolean;
  @ApiProperty({ format: "date-time" }) joinedAt: string;
}

class InvitationDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ description: "Masked for Viewers." }) email: string;
  @ApiProperty({ enum: ROLES }) role: Role;
  @ApiProperty({ format: "date-time" }) invitedAt: string;
}

class TeamResponse {
  @ApiProperty({ type: [MemberDto] }) members: MemberDto[];
  @ApiProperty({ type: [InvitationDto], description: "Invitations not yet used." }) invitations: InvitationDto[];
}

class InviteBody {
  @ApiProperty({ example: "colleague@xyratek.in" }) email: string;
  @ApiPropertyOptional({ enum: ROLES, default: "viewer" }) role?: Role;
}

class RoleBody {
  @ApiProperty({ enum: ROLES }) role: Role;
}

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.enum(ROLES).default("viewer"),
});
const roleSchema = z.object({ role: z.enum(ROLES) });

/**
 * Settings, Team and roles. Anyone in the workspace can see who is in it; only admins invite,
 * change roles or remove people. A workspace always keeps at least one admin.
 */
@ApiTags("team")
@Controller("v1/team")
@UseGuards(AuthGuard)
@ApiForbiddenResponse({ type: ErrorResponse })
export class TeamController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get()
  @ApiOperation({ operationId: "getTeam", summary: "Members and open invitations" })
  @ApiOkResponse({ type: TeamResponse })
  async team(@CurrentCaller() caller: Caller): Promise<TeamResponse> {
    const show = (email: string, own = false) => (caller.role === "viewer" && !own ? maskEmail(email) : email);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const members = await tx
        .select({
          userId: schema.users.id,
          name: schema.users.name,
          email: schema.users.email,
          role: schema.memberships.role,
          joinedAt: schema.memberships.createdAt,
        })
        .from(schema.memberships)
        .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
        .orderBy(asc(schema.memberships.createdAt));
      const invitations = await tx
        .select()
        .from(schema.invitations)
        .where(and(isNull(schema.invitations.acceptedAt), isNull(schema.invitations.revokedAt)))
        .orderBy(asc(schema.invitations.createdAt));
      return {
        members: members.map((m) => ({
          ...m,
          email: show(m.email, m.userId === caller.userId),
          isYou: m.userId === caller.userId,
          joinedAt: m.joinedAt.toISOString(),
        })),
        invitations: invitations.map((i) => ({
          id: i.id,
          email: show(i.email),
          role: i.role,
          invitedAt: i.createdAt.toISOString(),
        })),
      };
    });
  }

  @Post("invitations")
  @Roles("admin")
  @ApiOperation({ operationId: "invite", summary: "Invite someone by email (they then sign in with Google)" })
  @ApiBody({ type: InviteBody })
  @ApiOkResponse({ type: InvitationDto })
  async invite(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<InvitationDto> {
    const { email, role } = parseBody(inviteSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const [member] = await tx
        .select({ id: schema.memberships.id })
        .from(schema.memberships)
        .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
        .where(eq(schema.users.email, email));
      if (member) throw new ConflictException(`${email} is already in this workspace. Change their role instead.`);
      // A new invitation replaces an open one, so the latest role applies.
      await tx
        .update(schema.invitations)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(schema.invitations.email, email),
            isNull(schema.invitations.acceptedAt),
            isNull(schema.invitations.revokedAt),
          ),
        );
      const [created] = await tx
        .insert(schema.invitations)
        .values({ workspaceId: caller.workspaceId, email, role, invitedBy: caller.devBypass ? null : caller.userId })
        .returning();
      return {
        id: created!.id,
        email: created!.email,
        role: created!.role,
        invitedAt: created!.createdAt.toISOString(),
      };
    });
  }

  @Delete("invitations/:id")
  @Roles("admin")
  @HttpCode(204)
  @ApiOperation({ operationId: "revokeInvitation", summary: "Withdraw an invitation that has not been used" })
  @ApiNoContentResponse()
  async revoke(@CurrentCaller() caller: Caller, @Param("id", ParseUUIDPipe) id: string): Promise<void> {
    await withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const revoked = await tx
        .update(schema.invitations)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(schema.invitations.id, id),
            isNull(schema.invitations.acceptedAt),
            isNull(schema.invitations.revokedAt),
          ),
        )
        .returning({ id: schema.invitations.id });
      if (revoked.length === 0) throw new NotFoundException("No open invitation with that id.");
    });
  }

  @Patch("members/:userId")
  @Roles("admin")
  @ApiOperation({ operationId: "changeRole", summary: "Change a member's role" })
  @ApiBody({ type: RoleBody })
  @ApiOkResponse({ type: RoleBody })
  async changeRole(
    @CurrentCaller() caller: Caller,
    @Param("userId", ParseUUIDPipe) userId: string,
    @Body() body: unknown,
  ): Promise<RoleBody> {
    const { role } = parseBody(roleSchema, body);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const current = await this.membership(tx, userId);
      if (current.role === "admin" && role !== "admin") await this.keepAnAdmin(tx);
      await tx.update(schema.memberships).set({ role }).where(eq(schema.memberships.userId, userId));
      return { role };
    });
  }

  @Delete("members/:userId")
  @Roles("admin")
  @HttpCode(204)
  @ApiOperation({ operationId: "removeMember", summary: "Remove someone from the workspace" })
  @ApiNoContentResponse()
  async remove(@CurrentCaller() caller: Caller, @Param("userId", ParseUUIDPipe) userId: string): Promise<void> {
    await withWorkspace(this.db, caller.workspaceId, async (tx) => {
      const current = await this.membership(tx, userId);
      if (current.role === "admin") await this.keepAnAdmin(tx);
      await tx.delete(schema.memberships).where(eq(schema.memberships.userId, userId));
    });
  }

  private async membership(tx: Transaction, userId: string) {
    const [row] = await tx.select().from(schema.memberships).where(eq(schema.memberships.userId, userId));
    if (!row) throw new NotFoundException("That person is not in this workspace.");
    return row;
  }

  /** Refuses a change that would leave the workspace without an admin. Call before demoting or removing one. */
  private async keepAnAdmin(tx: Transaction) {
    // Lock the admins' rows so two admins demoting each other at once cannot both succeed.
    const admins = await tx
      .select({ id: schema.memberships.id })
      .from(schema.memberships)
      .where(eq(schema.memberships.role, "admin"))
      .for("update");
    if (admins.length <= 1)
      throw new ConflictException("A workspace needs at least one admin. Make someone else an admin first.");
  }
}
