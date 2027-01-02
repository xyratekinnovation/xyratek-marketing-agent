import { Controller, Get, Inject, Query, UseGuards } from "@nestjs/common";
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import { type Database, schema, type Transaction, withWorkspace } from "@xyratek/db";
import { and, desc, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import { AGENT_ACTIONS, describeAction, isProblem } from "../common/actions.js";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";
import { env } from "../env.js";

const AGENTS = ["crawler", "research", "scoring", "strategist", "drafting", "sending", "replies"] as const;

class AgentSummaryDto {
  @ApiProperty({ enum: AGENTS }) agent: (typeof AGENTS)[number];
  @ApiProperty({ type: String, format: "date-time", nullable: true }) lastRunAt: string | null;
  @ApiProperty({ description: "Runs in the last 24 hours." }) runs24h: number;
  @ApiProperty({ description: "Runs in the last 7 days." }) runs7d: number;
  @ApiProperty({ description: "Runs in the last 7 days that need a look." }) problems7d: number;
  @ApiProperty({ type: String, nullable: true, description: "The latest problem, in words." }) lastProblem:
    string | null;
}

class ModelSpendDto {
  @ApiProperty() model: string;
  @ApiProperty() calls: number;
  @ApiProperty() costUsd: number;
}

class SpendDto {
  @ApiProperty({ description: "AI spend this calendar month (UTC), US dollars." }) monthUsd: number;
  @ApiProperty({ description: "The monthly limit; calls are refused past it." }) budgetUsd: number;
  @ApiProperty() calls: number;
  @ApiProperty({ description: "Calls that cost nothing (free tier)." }) freeCalls: number;
  @ApiProperty({ description: "Calls refused: no key, budget spent, or personal data to a free model." })
  refused: number;
  @ApiProperty({ type: [ModelSpendDto] }) byModel: ModelSpendDto[];
}

class AgentsResponse {
  @ApiProperty({ type: [AgentSummaryDto] }) agents: AgentSummaryDto[];
  @ApiProperty({ type: SpendDto }) spend: SpendDto;
}

class RunDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ format: "date-time" }) at: string;
  @ApiProperty({ enum: AGENTS }) agent: string;
  @ApiProperty({ type: String, nullable: true, description: "The brand worked on." }) brand: string | null;
  @ApiProperty({ type: String, format: "uuid", nullable: true }) companyId: string | null;
  @ApiProperty({ type: String, format: "uuid", nullable: true, description: "Set when the run was on a campaign." })
  campaignId: string | null;
  @ApiProperty({ description: "What happened, in words." }) result: string;
  @ApiProperty() problem: boolean;
  @ApiProperty({ type: String, nullable: true, description: "AI model or scoring version, when one was used." })
  model: string | null;
}

class RunsResponse {
  @ApiProperty({ type: [RunDto] }) data: RunDto[];
  @ApiProperty({ type: String, nullable: true, description: "Pass as before for the next page." })
  next: string | null;
}

class AuditEntryDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty({ format: "date-time" }) at: string;
  @ApiProperty({ enum: ["user", "agent", "system"] }) actorType: string;
  @ApiProperty({ description: "A teammate's name, an agent or System." }) actor: string;
  @ApiProperty({ description: "What happened, in words." }) what: string;
  @ApiProperty({ type: String, nullable: true, description: "The brand or campaign it concerned, if any." })
  brand: string | null;
  @ApiProperty({ type: String, format: "uuid", nullable: true }) companyId: string | null;
  @ApiProperty({ type: String, format: "uuid", nullable: true }) campaignId: string | null;
}

class AuditResponse {
  @ApiProperty({ type: [AuditEntryDto] }) data: AuditEntryDto[];
  @ApiProperty({ type: String, nullable: true, description: "Pass as before for the next page." }) next: string | null;
}

const runsQuery = z.object({
  agent: z.enum(AGENTS).optional(),
  problems: z.enum(["true", "false"]).optional(),
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const auditQuery = z.object({
  actor: z.enum(["user", "agent", "system"]).optional(),
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const AGENT_NAMES: Record<string, string> = {
  crawler: "Crawler",
  research: "Research agent",
  scoring: "Scoring",
  strategist: "Strategist",
  drafting: "Drafting agent",
  sending: "Sender",
  replies: "Reply reader",
};

/**
 * The agent console and the audit log. Built on two records that already exist: the audit log (every
 * agent run writes one entry, counts only) and model_calls (every AI call with its cost).
 */
@ApiTags("agents")
@Controller("v1")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class AgentsController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Get("agents")
  @ApiOperation({ operationId: "agentSummary", summary: "Each agent's recent activity and this month's AI spend" })
  @ApiOkResponse({ type: AgentsResponse })
  async summary(@CurrentCaller() { workspaceId }: Caller): Promise<AgentsResponse> {
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const day = new Date(Date.now() - 86_400_000);
      const week = new Date(Date.now() - 7 * 86_400_000);
      const agents: AgentSummaryDto[] = [];
      for (const agent of AGENTS) {
        const recent = await tx
          .select({ action: schema.auditLog.action, data: schema.auditLog.data, at: schema.auditLog.createdAt })
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.actorType, "agent"),
              eq(schema.auditLog.actorId, agent),
              gte(schema.auditLog.createdAt, week),
            ),
          )
          .orderBy(desc(schema.auditLog.createdAt))
          .limit(5000);
        const [last] = recent.length
          ? [recent[0]!]
          : await tx
              .select({ at: schema.auditLog.createdAt })
              .from(schema.auditLog)
              .where(and(eq(schema.auditLog.actorType, "agent"), eq(schema.auditLog.actorId, agent)))
              .orderBy(desc(schema.auditLog.createdAt))
              .limit(1);
        const problems = recent.filter((r) => isProblem(r.action, r.data));
        agents.push({
          agent,
          lastRunAt: last?.at.toISOString() ?? null,
          runs24h: recent.filter((r) => r.at >= day).length,
          runs7d: recent.length,
          problems7d: problems.length,
          lastProblem: problems[0] ? describeAction(problems[0].action, problems[0].data) : null,
        });
      }

      const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const byModel = await tx
        .select({
          model: schema.modelCalls.model,
          calls: sql<number>`count(*)::int`,
          micro: sql<number>`coalesce(sum(${schema.modelCalls.costMicroUsd}), 0)::bigint`,
          free: sql<number>`count(*) filter (where ${schema.modelCalls.status} = 'ok' and ${schema.modelCalls.costMicroUsd} = 0)::int`,
          refused: sql<number>`count(*) filter (where ${schema.modelCalls.status} = 'refused')::int`,
        })
        .from(schema.modelCalls)
        .where(gte(schema.modelCalls.createdAt, monthStart))
        .groupBy(schema.modelCalls.model)
        .orderBy(desc(sql`count(*)`));
      const total = byModel.reduce((a, m) => a + Number(m.micro), 0);
      return {
        agents,
        spend: {
          monthUsd: total / 1_000_000,
          budgetUsd: env.MODEL_MONTHLY_BUDGET_USD,
          calls: byModel.reduce((a, m) => a + m.calls, 0),
          freeCalls: byModel.reduce((a, m) => a + m.free, 0),
          refused: byModel.reduce((a, m) => a + m.refused, 0),
          byModel: byModel.map((m) => ({ model: m.model, calls: m.calls, costUsd: Number(m.micro) / 1_000_000 })),
        },
      };
    });
  }

  @Get("agents/runs")
  @ApiOperation({ operationId: "agentRuns", summary: "Recent agent runs, newest first" })
  @ApiQuery({ name: "agent", required: false, enum: AGENTS })
  @ApiQuery({ name: "problems", required: false, enum: ["true", "false"], description: "Only runs that need a look" })
  @ApiQuery({ name: "before", required: false, description: "For the next page: the previous page's next" })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ type: RunsResponse })
  async runs(@CurrentCaller() { workspaceId }: Caller, @Query() query: unknown): Promise<RunsResponse> {
    const q = parseBody(runsQuery, query ?? {});
    const actions = q.agent ? AGENT_ACTIONS[q.agent]! : Object.values(AGENT_ACTIONS).flat();
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const where: SQL[] = [eq(schema.auditLog.actorType, "agent"), inArray(schema.auditLog.action, actions)];
      if (q.agent) where.push(eq(schema.auditLog.actorId, q.agent));
      if (q.before) where.push(before(q.before));
      if (q.problems === "true") {
        where.push(
          sql`((${schema.auditLog.action} = 'company.crawled' and ${schema.auditLog.data}->>'status' in ('unreachable','error'))
            or (${schema.auditLog.action} = 'company.researched' and ${schema.auditLog.data}->>'status' in ('refused','error'))
            or (${schema.auditLog.action} = 'message.drafted' and ${schema.auditLog.data}->>'status' = 'skipped')
            or ${schema.auditLog.action} = 'message.send_failed')`,
        );
      }
      const rows = await tx
        .select()
        .from(schema.auditLog)
        .where(and(...where))
        .orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const brands = await brandsFor(tx, page);
      return {
        data: page.map((r) => {
          const brand = brands.get(r.entityId ?? "");
          return {
            id: r.id,
            at: r.createdAt.toISOString(),
            agent: r.actorId,
            brand: brand?.name ?? null,
            companyId: brand?.kind === "company" ? brand.id : null,
            campaignId: brand?.kind === "campaign" ? brand.id : null,
            result: describeAction(r.action, r.data),
            problem: isProblem(r.action, r.data),
            model:
              typeof r.data.model === "string"
                ? r.data.model
                : typeof r.data.version === "string"
                  ? r.data.version
                  : null,
          };
        }),
        next: rows.length > q.limit ? cursor(page.at(-1)!) : null,
      };
    });
  }

  @Get("audit")
  @Roles("admin", "growth_manager")
  @ApiOperation({
    operationId: "auditLog",
    summary: "Every recorded change, export, import and agent run, newest first",
  })
  @ApiQuery({ name: "actor", required: false, enum: ["user", "agent", "system"] })
  @ApiQuery({ name: "before", required: false })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ type: AuditResponse })
  async audit(@CurrentCaller() { workspaceId }: Caller, @Query() query: unknown): Promise<AuditResponse> {
    const q = parseBody(auditQuery, query ?? {});
    return withWorkspace(this.db, workspaceId, async (tx) => {
      const where: SQL[] = [];
      if (q.actor) where.push(eq(schema.auditLog.actorType, q.actor));
      if (q.before) where.push(before(q.before));
      const rows = await tx
        .select()
        .from(schema.auditLog)
        .where(where.length ? and(...where) : undefined)
        .orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const brands = await brandsFor(tx, page);
      const userIds = [...new Set(page.filter((r) => r.actorType === "user").map((r) => r.actorId))].filter((id) =>
        /^[0-9a-f-]{36}$/i.test(id),
      );
      const users = userIds.length
        ? await tx
            .select({ id: schema.users.id, name: schema.users.name })
            .from(schema.users)
            .where(inArray(schema.users.id, userIds))
        : [];
      const name = new Map(users.map((u) => [u.id, u.name]));
      return {
        data: page.map((r) => {
          const brand = brands.get(r.entityId ?? "");
          return {
            id: r.id,
            at: r.createdAt.toISOString(),
            actorType: r.actorType,
            actor:
              r.actorType === "user"
                ? (name.get(r.actorId) ?? "Developer (local sign-in)")
                : r.actorType === "agent"
                  ? (AGENT_NAMES[r.actorId] ?? r.actorId)
                  : "System",
            what: describeAction(r.action, r.data),
            brand: brand?.name ?? null,
            companyId: brand?.kind === "company" ? brand.id : null,
            campaignId: brand?.kind === "campaign" ? brand.id : null,
          };
        }),
        next: rows.length > q.limit ? cursor(page.at(-1)!) : null,
      };
    });
  }
}

/** Paging cursor: the last entry's id. The database compares (time, id) exactly, so entries written in
 * one transaction (same time) are neither skipped nor repeated. */
function cursor(r: { id: string }) {
  return r.id;
}
function before(id: string) {
  return sql`(${schema.auditLog.createdAt}, ${schema.auditLog.id}) < (select a.created_at, a.id from audit_log a where a.id = ${id}::uuid)`;
}

/** Brand names for entries about a company or a lead. */
/** What each entry was about: a brand (for company and lead entries) or a campaign, with its name. */
async function brandsFor(tx: Transaction, rows: { entityType: string | null; entityId: string | null }[]) {
  const out = new Map<string, { id: string; name: string; kind: "company" | "campaign" }>();
  const ids = (type: string) => rows.filter((r) => r.entityType === type && r.entityId).map((r) => r.entityId!);
  const companyIds = ids("company");
  const leadIds = ids("lead");
  const campaignIds = ids("campaign");
  if (companyIds.length) {
    const cs = await tx
      .select({ id: schema.companies.id, name: schema.companies.name })
      .from(schema.companies)
      .where(inArray(schema.companies.id, companyIds));
    cs.forEach((c) => out.set(c.id, { ...c, kind: "company" }));
  }
  if (leadIds.length) {
    const ls = await tx
      .select({ leadId: schema.leads.id, id: schema.companies.id, name: schema.companies.name })
      .from(schema.leads)
      .innerJoin(schema.companies, eq(schema.companies.id, schema.leads.companyId))
      .where(inArray(schema.leads.id, leadIds));
    ls.forEach((l) => out.set(l.leadId, { id: l.id, name: l.name, kind: "company" }));
  }
  if (campaignIds.length) {
    const ks = await tx
      .select({ id: schema.campaigns.id, name: schema.campaigns.name })
      .from(schema.campaigns)
      .where(inArray(schema.campaigns.id, campaignIds));
    ks.forEach((k) => out.set(k.id, { ...k, kind: "campaign" }));
  }
  return out;
}
