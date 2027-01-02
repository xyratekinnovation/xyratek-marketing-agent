// The compliance gate's settings and a campaign's gate view: the kill switch (who may pull it), country
// confirmation (admins only, with a note), and what the gate says about approved emails as things change.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DEFAULT_STEPS, EMAIL_FOOTER, fillTemplate, schema } from "@xyratek/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
let campaignId = "";

beforeAll(async () => {
  people = await createPeople();
  const ws = people.workspaceId;
  const [k] = await people.db
    .insert(schema.campaigns)
    .values({
      workspaceId: ws,
      name: "Furniture India",
      offer: "configurator",
      countries: ["IN"],
      tiers: ["A"],
      steps: DEFAULT_STEPS.configurator,
    })
    .returning();
  campaignId = k!.id;
  const [c] = await people.db
    .insert(schema.companies)
    .values({ workspaceId: ws, name: "Oak", domain: "oak-gate.example", country: "IN", platform: "shopify" })
    .returning();
  const [l] = await people.db.insert(schema.leads).values({ workspaceId: ws, companyId: c!.id }).returning();
  const [p] = await people.db
    .insert(schema.contacts)
    .values({
      workspaceId: ws,
      companyId: c!.id,
      name: "Priya",
      email: "priya@oak-gate.example",
      emailStatus: "valid",
      lawfulBasis: "legitimate_interest",
    })
    .returning();
  const [cl] = await people.db
    .insert(schema.campaignLeads)
    .values({ workspaceId: ws, campaignId, companyId: c!.id, leadId: l!.id, position: 1, score: 90 })
    .returning();
  const body = fillTemplate(`Hi {first_name},\n\nOak sells sofas.${EMAIL_FOOTER}`, {
    firstName: "Priya",
    brand: "Oak",
    senderName: "Kishore",
  });
  await people.db.insert(schema.messages).values({
    workspaceId: ws,
    campaignId,
    campaignLeadId: cl!.id,
    companyId: c!.id,
    contactId: p!.id,
    step: 0,
    status: "approved",
    subject: "Sofas at Oak",
    body,
    model: "template-v1",
  });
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
const gate = async () => (await api().get(`/v1/campaigns/${campaignId}/gate`).set(as(people.viewer)).expect(200)).body;
const codes = (g: { items: { reasons: { code: string }[] }[] }) => g.items[0]!.reasons.map((r) => r.code);

describe("compliance settings", () => {
  it("starts unpaused, at 15 a day, with no country confirmed", async () => {
    const res = await api().get("/v1/compliance").set(as(people.viewer)).expect(200);
    expect(res.body).toMatchObject({ sendingPaused: false, dailyLimit: 15 });
    expect(res.body.countries.map((c: { country: string; confirmed: null }) => [c.country, c.confirmed])).toEqual([
      ["IN", null],
      ["AE", null],
      ["GB", null],
    ]);
    expect(res.body.countries[2].rules.join(" ")).toMatch(/sole traders/);
  });

  it("lets admins and growth managers pull the kill switch, and nobody else", async () => {
    await api().post("/v1/compliance/pause").set(as(people.reviewer)).expect(403);
    await api().post("/v1/compliance/pause").set(as(people.viewer)).expect(403);
    await api().post("/v1/compliance/pause").set(as(people.growthManager)).expect(200);
    const res = await api().get("/v1/compliance").set(as(people.viewer)).expect(200);
    expect(res.body).toMatchObject({ sendingPaused: true, pausedByName: expect.any(String) });
    expect(codes(await gate())).toContain("paused");
    await api().post("/v1/compliance/resume").set(as(people.admin)).expect(200);
    expect(codes(await gate())).not.toContain("paused");
  });

  it("lets only admins confirm a country, with a real note", async () => {
    await api()
      .post("/v1/compliance/countries/IN/confirm")
      .set(as(people.growthManager))
      .send({ note: "Lawyer said fine" })
      .expect(403);
    await api().post("/v1/compliance/countries/IN/confirm").set(as(people.admin)).send({ note: "ok" }).expect(400);
    await api()
      .post("/v1/compliance/countries/XX/confirm")
      .set(as(people.admin))
      .send({ note: "A long enough note" })
      .expect(400);
    await api()
      .post("/v1/compliance/countries/in/confirm")
      .set(as(people.admin))
      .send({ note: "Checked with our lawyer on 2 Jan 2027" })
      .expect(200);
    const res = await api().get("/v1/compliance").set(as(people.viewer)).expect(200);
    expect(res.body.countries[0].confirmed).toMatchObject({ note: "Checked with our lawyer on 2 Jan 2027" });
  });
});

describe("a campaign's gate", () => {
  it("makes an approved email wait until the campaign starts, and blocks it when the brand is suppressed", async () => {
    let g = await gate();
    expect(g).toMatchObject({ pass: 0, block: 0, wait: 1 });
    expect(codes(g)).toContain("campaign_not_started");
    expect(codes(g)).not.toContain("country_not_confirmed");

    await people.db.update(schema.campaigns).set({ status: "active" }).where(eq(schema.campaigns.id, campaignId));
    g = await gate();
    // Only the clock can hold it back now.
    expect(codes(g).filter((c) => c !== "outside_hours")).toEqual([]);

    await people.db.insert(schema.suppressions).values({
      workspaceId: people.workspaceId,
      kind: "domain",
      value: "oak-gate.example",
      reason: "test",
    });
    g = await gate();
    expect(g).toMatchObject({ block: 1 });
    expect(g.reasons[0]).toMatchObject({ code: "suppressed_domain", kind: "block", count: 1 });
  });

  it("stops sending to a country when its confirmation is withdrawn, and records it all", async () => {
    await api().delete("/v1/compliance/countries/IN/confirm").set(as(people.admin)).expect(200);
    expect(codes(await gate())).toContain("country_not_confirmed");
    const log = await api().get("/v1/audit?limit=20").set(as(people.admin)).expect(200);
    const words = log.body.data.map((e: { what: string }) => e.what);
    expect(words).toEqual(
      expect.arrayContaining([
        "Paused all sending (kill switch)",
        "Resumed sending",
        "Confirmed the sending rules for India",
        "Withdrew the sending rules for India: sending there stops",
      ]),
    );
  });

  it("keeps other workspaces out", async () => {
    await api().get(`/v1/campaigns/${campaignId}/gate`).set(as(people.sampleViewer)).expect(404);
  });
});
