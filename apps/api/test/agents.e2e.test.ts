// The agent console and the audit log: summaries, problems, spend, paging, roles and isolation.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { recordAudit, schema, withWorkspace } from "@xyratek/db";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
let companyId = "";

beforeAll(async () => {
  people = await createPeople();
  const ws = people.workspaceId;
  const [c] = await people.db
    .insert(schema.companies)
    .values({ workspaceId: ws, name: "Oak & Weave", domain: "oak.example", country: "IN" })
    .returning();
  companyId = c!.id;
  const [l] = await people.db.insert(schema.leads).values({ workspaceId: ws, companyId }).returning();
  await withWorkspace(people.db, ws, async (tx) => {
    const agent = (
      actorId: string,
      action: string,
      entityType: string,
      entityId: string,
      data: Record<string, unknown>,
    ) => recordAudit(tx, { workspaceId: ws, actorType: "agent", actorId, action, entityType, entityId, data });
    await agent("crawler", "company.crawled", "company", companyId, { status: "ok", signals: 4 });
    await agent("crawler", "company.crawled", "company", companyId, { status: "unreachable", signals: 0 });
    await agent("research", "company.researched", "company", companyId, {
      status: "ok",
      findings: 3,
      pages: 2,
      model: "gemini-3.1-flash-lite",
    });
    await agent("research", "company.researched", "company", companyId, {
      status: "refused",
      reason: "provider_not_configured",
    });
    await agent("scoring", "lead.scored", "lead", l!.id, {
      offer: "configurator",
      score: 82,
      tier: "A",
      version: "rules-v1",
    });
    await recordAudit(tx, {
      workspaceId: ws,
      actorType: "user",
      actorId: people.admin.userId,
      action: "leads.exported",
      entityType: "lead",
      data: { rows: 12 },
    });
  });
  await people.db.insert(schema.modelCalls).values([
    {
      workspaceId: ws,
      purpose: "company_research",
      agent: "research",
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
      dataClass: "public",
      status: "ok",
      costMicroUsd: 0,
    },
    {
      workspaceId: ws,
      purpose: "lead_scoring",
      agent: "scoring",
      provider: "anthropic",
      model: "claude-haiku-5-5",
      dataClass: "public",
      status: "ok",
      costMicroUsd: 1250,
    },
    {
      workspaceId: ws,
      purpose: "company_research",
      agent: "research",
      provider: "anthropic",
      model: "claude-haiku-5-5",
      dataClass: "public",
      status: "refused",
      costMicroUsd: 0,
    },
  ]);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(moduleRef.createNestApplication({ logger: false }));
  await app.init();
});

afterAll(async () => {
  await app?.close();
  await people?.cleanUp();
});

const as = (who: Person) => ({ authorization: `Bearer ${who.token}` });
const api = () => request(app.getHttpServer());

describe("agent console", () => {
  it("summarises each agent and this month's AI spend", async () => {
    const res = await api().get("/v1/agents").set(as(people.viewer)).expect(200);
    const by = Object.fromEntries(res.body.agents.map((a: { agent: string }) => [a.agent, a]));
    expect(by.crawler).toMatchObject({
      runs24h: 2,
      runs7d: 2,
      problems7d: 1,
      lastProblem: "Website could not be reached",
    });
    expect(by.research).toMatchObject({
      problems7d: 1,
      lastProblem: "Research waiting: no AI key, or the month's AI budget is spent",
    });
    expect(by.scoring).toMatchObject({ runs7d: 1, problems7d: 0, lastProblem: null });
    expect(res.body.spend).toMatchObject({ monthUsd: 0.00125, budgetUsd: 5, calls: 3, freeCalls: 1, refused: 1 });
  });

  it("lists runs in words with the brand, filters problems, and pages", async () => {
    const all = await api().get("/v1/agents/runs").set(as(people.viewer)).expect(200);
    expect(all.body.data).toHaveLength(5);
    expect(all.body.data.find((r: { agent: string }) => r.agent === "scoring")).toMatchObject({
      brand: "Oak & Weave",
      companyId,
      result: "Scored: best fit configurator 82, tier A",
      model: "rules-v1",
    });
    const problems = await api().get("/v1/agents/runs?problems=true").set(as(people.viewer)).expect(200);
    expect(problems.body.data.map((r: { result: string }) => r.result).sort()).toEqual([
      "Research waiting: no AI key, or the month's AI budget is spent",
      "Website could not be reached",
    ]);
    const research = await api().get("/v1/agents/runs?agent=research").set(as(people.viewer)).expect(200);
    expect(research.body.data.every((r: { agent: string }) => r.agent === "research")).toBe(true);
    const first = await api().get("/v1/agents/runs?limit=2").set(as(people.viewer)).expect(200);
    expect(first.body.data).toHaveLength(2);
    const second = await api()
      .get(`/v1/agents/runs?limit=2&before=${encodeURIComponent(first.body.next)}`)
      .set(as(people.viewer))
      .expect(200);
    const third = await api()
      .get(`/v1/agents/runs?limit=2&before=${encodeURIComponent(second.body.next)}`)
      .set(as(people.viewer))
      .expect(200);
    // All five, once each, even though they were written in one transaction.
    const ids = [...first.body.data, ...second.body.data, ...third.body.data].map((r: { id: string }) => r.id);
    expect(new Set(ids).size).toBe(5);
    expect(third.body.next).toBeNull();
    await api().get("/v1/agents/runs?limit=abc").set(as(people.viewer)).expect(400);
  });
});

describe("audit log", () => {
  it("is for admins and growth managers, with names and words", async () => {
    await api().get("/v1/audit").set(as(people.viewer)).expect(403);
    await api().get("/v1/audit").set(as(people.reviewer)).expect(403);
    const res = await api().get("/v1/audit").set(as(people.growthManager)).expect(200);
    expect(res.body.data.find((e: { what: string }) => e.what === "Exported 12 leads to CSV")).toMatchObject({
      actor: "admin",
      actorType: "user",
    });
    expect(res.body.data.find((e: { actor: string }) => e.actor === "Research agent")).toMatchObject({
      brand: "Oak & Weave",
    });
    const users = await api().get("/v1/audit?actor=user").set(as(people.admin)).expect(200);
    expect(users.body.data.every((e: { actorType: string }) => e.actorType === "user")).toBe(true);
  });

  it("keeps workspaces apart", async () => {
    const res = await api().get("/v1/agents/runs").set(as(people.sampleViewer)).expect(200);
    expect(res.body.data.some((r: { companyId: string }) => r.companyId === companyId)).toBe(false);
  });
});
