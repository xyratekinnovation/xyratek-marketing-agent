// Campaigns: options, audience preview, creating a draft, editing, refreshing, removing brands, roles,
// the strategist request, deletion and workspace isolation.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { schema } from "@xyratek/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
let icpId = "";
const ids: Record<string, string> = {};

async function brand(name: string, score: number, opts: { country?: "IN" | "GB"; contact?: boolean } = {}) {
  const ws = people.workspaceId;
  const [c] = await people.db
    .insert(schema.companies)
    .values({
      workspaceId: ws,
      name,
      domain: `${name.toLowerCase()}.example`,
      country: opts.country ?? "IN",
      category: "Furniture",
      platform: "shopify",
    })
    .returning();
  const [l] = await people.db.insert(schema.leads).values({ workspaceId: ws, companyId: c!.id }).returning();
  await people.db.insert(schema.leadScores).values({
    workspaceId: ws,
    leadId: l!.id,
    offer: "configurator",
    score,
    reasons: [{ text: `${name} sells many variants` }],
    modelVersion: "rules-v1",
  });
  if (opts.contact !== false) {
    await people.db.insert(schema.contacts).values({
      workspaceId: ws,
      companyId: c!.id,
      name: `Owner ${name}`,
      email: `owner@${c!.domain}`,
      lawfulBasis: "legitimate_interest",
    });
  }
  ids[name] = c!.id;
}

beforeAll(async () => {
  people = await createPeople();
  const ws = people.workspaceId;
  const [svc] = await people.db
    .insert(schema.services)
    .values({
      workspaceId: ws,
      name: "3D product configurator",
      offer: "configurator",
      pitch: "See it in 3D.",
      isLeadOffer: true,
    })
    .returning();
  const [icp] = await people.db
    .insert(schema.icps)
    .values({ workspaceId: ws, serviceId: svc!.id, name: "India furniture", rules: { countries: ["IN"] } })
    .returning();
  icpId = icp!.id;
  await brand("Oak", 88);
  await brand("Teak", 66);
  await brand("Pine", 30);
  await brand("Ash", 80, { contact: false });
  await brand("Elm", 77, { country: "GB" });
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
const settings = {
  offer: "configurator",
  countries: ["IN", "GB"],
  tiers: ["A", "B"],
  categories: ["Furniture"],
};
const steps = [
  { day: 0, channel: "email", goal: "Intro with a 3D view" },
  { day: 4, channel: "email", goal: "Follow-up on returns" },
];
let campaignId = "";

describe("campaigns", () => {
  it("offers the lead offers with default steps, the ICPs and the categories", async () => {
    const res = await api().get("/v1/campaigns/options").set(as(people.viewer)).expect(200);
    expect(res.body.offers).toEqual([
      expect.objectContaining({ offer: "configurator", name: "3D product configurator" }),
    ]);
    expect(res.body.offers[0].defaultSteps[0]).toMatchObject({ day: 0, channel: "email" });
    expect(res.body.icps).toEqual([{ id: icpId, name: "India furniture", offer: "configurator" }]);
    expect(res.body.categories).toEqual(["Furniture"]);
  });

  it("previews the audience with counts and skip reasons; viewers may not", async () => {
    await api().post("/v1/campaigns/preview").set(as(people.viewer)).send(settings).expect(403);
    const res = await api().post("/v1/campaigns/preview").set(as(people.growthManager)).send(settings).expect(200);
    expect(res.body).toMatchObject({
      count: 3,
      byCountry: { IN: 2, GB: 1 },
      byTier: { A: 2, B: 1 },
      skipped: { noContact: 1 },
    });
    expect(res.body.top.map((b: { name: string }) => b.name)).toEqual(["Oak", "Elm", "Teak"]);
    const withIcp = await api()
      .post("/v1/campaigns/preview")
      .set(as(people.growthManager))
      .send({ ...settings, icpId })
      .expect(200);
    expect(withIcp.body).toMatchObject({ count: 2, skipped: { icpMismatch: 1 } });
  });

  it("refuses a bad sequence and a cap above the limit", async () => {
    const bad = await api()
      .post("/v1/campaigns")
      .set(as(people.admin))
      .send({ ...settings, name: "Bad", steps: [{ day: 2, channel: "linkedin_task", goal: "Connect" }], dailyCap: 15 })
      .expect(400);
    expect(bad.body.error.message).toMatch(/first step is on day 0/);
    await api()
      .post("/v1/campaigns")
      .set(as(people.admin))
      .send({ ...settings, name: "Too fast", steps, dailyCap: 500 })
      .expect(400);
  });

  it("creates a draft with the audience in order and asks the strategist", async () => {
    const res = await api()
      .post("/v1/campaigns")
      .set(as(people.growthManager))
      .send({ ...settings, name: "Furniture, India and UK", steps, dailyCap: 15 })
      .expect(201);
    campaignId = res.body.id;
    expect(res.body.brands).toBe(3);
    const c = await api().get(`/v1/campaigns/${campaignId}`).set(as(people.viewer)).expect(200);
    expect(c.body).toMatchObject({ status: "draft", brands: 3, planPending: true, plan: null, dailyCap: 15 });
    expect(c.body.audience.map((b: { name: string; position: number }) => [b.name, b.position])).toEqual([
      ["Oak", 1],
      ["Elm", 2],
      ["Teak", 3],
    ]);
    const list = await api().get("/v1/campaigns").set(as(people.viewer)).expect(200);
    expect(list.body.map((x: { id: string }) => x.id)).toEqual([campaignId]);
  });

  it("does not put a brand in two open campaigns", async () => {
    const res = await api().post("/v1/campaigns/preview").set(as(people.admin)).send(settings).expect(200);
    expect(res.body).toMatchObject({ count: 0, skipped: { inOtherCampaign: 3 } });
  });

  it("edits a draft, removes a brand that stays removed after a refresh, and records it all", async () => {
    await api().patch(`/v1/campaigns/${campaignId}`).set(as(people.reviewer)).send({ dailyCap: 10 }).expect(403);
    await api().patch(`/v1/campaigns/${campaignId}`).set(as(people.admin)).send({ dailyCap: 10 }).expect(200);
    await api()
      .post(`/v1/campaigns/${campaignId}/brands`)
      .set(as(people.admin))
      .send({ companyIds: [ids.Elm], action: "remove" })
      .expect(200, { updated: 1 });
    await brand("Birch", 90);
    const refreshed = await api().post(`/v1/campaigns/${campaignId}/refresh`).set(as(people.admin)).expect(200);
    expect(refreshed.body).toEqual({ brands: 3, added: 1, dropped: 0 });
    const c = await api().get(`/v1/campaigns/${campaignId}`).set(as(people.viewer)).expect(200);
    expect(c.body.dailyCap).toBe(10);
    expect(c.body.audience.map((b: { name: string; status: string }) => `${b.name}:${b.status}`)).toEqual([
      "Birch:planned",
      "Oak:planned",
      "Teak:planned",
      "Elm:removed",
    ]);
    const log = await api().get("/v1/audit?limit=20").set(as(people.admin)).expect(200);
    const words = log.body.data.map((e: { what: string }) => e.what);
    expect(words).toContain("Removed 1 brand from a campaign");
    expect(words).toContain("Campaign audience refreshed: 3 brands (1 new, 0 dropped)");
    expect(log.body.data.find((e: { campaignId: string | null }) => e.campaignId === campaignId)).toMatchObject({
      brand: "Furniture, India and UK",
    });
  });

  it("asks the strategist again, and only changes drafts", async () => {
    await people.db
      .update(schema.campaigns)
      .set({ plannedAt: new Date(Date.now() + 1000) })
      .where(eq(schema.campaigns.id, campaignId));
    expect((await api().get(`/v1/campaigns/${campaignId}`).set(as(people.viewer))).body.planPending).toBe(false);
    await new Promise((r) => setTimeout(r, 1100));
    await api().post(`/v1/campaigns/${campaignId}/plan`).set(as(people.admin)).expect(202);
    expect((await api().get(`/v1/campaigns/${campaignId}`).set(as(people.viewer))).body.planPending).toBe(true);
    await people.db.update(schema.campaigns).set({ status: "active" }).where(eq(schema.campaigns.id, campaignId));
    await api().patch(`/v1/campaigns/${campaignId}`).set(as(people.admin)).send({ name: "Renamed" }).expect(409);
    await people.db.update(schema.campaigns).set({ status: "draft" }).where(eq(schema.campaigns.id, campaignId));
  });

  it("asks for first emails once, lists drafts with emails masked for viewers, and drops drafts of removed brands", async () => {
    await api().post(`/v1/campaigns/${campaignId}/drafts`).set(as(people.viewer)).expect(403);
    await api().post(`/v1/campaigns/${campaignId}/drafts`).set(as(people.admin)).expect(202, { updated: 1 });
    await api().post(`/v1/campaigns/${campaignId}/drafts`).set(as(people.admin)).expect(202, { updated: 0 });
    const ws = people.workspaceId;
    const rows = await people.db
      .select()
      .from(schema.campaignLeads)
      .where(eq(schema.campaignLeads.campaignId, campaignId));
    const oak = rows.find((r) => r.companyId === ids.Oak)!;
    const [contact] = await people.db.select().from(schema.contacts).where(eq(schema.contacts.companyId, ids.Oak!));
    await people.db.insert(schema.messages).values({
      workspaceId: ws,
      campaignId,
      campaignLeadId: oak.id,
      companyId: ids.Oak!,
      contactId: contact!.id,
      step: 0,
      subjectTemplate: "Sofas at {brand}",
      bodyTemplate: "Hi {first_name}",
      subject: "Sofas at Oak",
      body: "Hi Owner",
      citations: [{ signalId: "s", label: "Oak sofas", sourceUrl: "https://oak.example" }],
      model: "template-v1",
    });
    const c = await api().get(`/v1/campaigns/${campaignId}`).set(as(people.viewer)).expect(200);
    expect(c.body).toMatchObject({ draftsRequested: true, drafts: { drafted: 1, skipped: 0, sent: 0 } });
    const forViewer = await api().get(`/v1/campaigns/${campaignId}/messages`).set(as(people.viewer)).expect(200);
    expect(forViewer.body[0]).toMatchObject({ brand: "Oak", subject: "Sofas at Oak", status: "drafted" });
    expect(forViewer.body[0].contactEmail).not.toBe("owner@oak.example");
    expect(forViewer.body[0].citations).toEqual([{ label: "Oak sofas", sourceUrl: "https://oak.example" }]);
    const forAdmin = await api().get(`/v1/campaigns/${campaignId}/messages`).set(as(people.admin)).expect(200);
    expect(forAdmin.body[0].contactEmail).toBe("owner@oak.example");
    await api()
      .post(`/v1/campaigns/${campaignId}/brands`)
      .set(as(people.admin))
      .send({ companyIds: [ids.Oak], action: "remove" })
      .expect(200);
    expect((await api().get(`/v1/campaigns/${campaignId}/messages`).set(as(people.admin))).body).toEqual([]);
    await api()
      .post(`/v1/campaigns/${campaignId}/brands`)
      .set(as(people.admin))
      .send({ companyIds: [ids.Oak], action: "restore" })
      .expect(200);
  });

  it("keeps other workspaces out", async () => {
    await api().get(`/v1/campaigns/${campaignId}`).set(as(people.sampleViewer)).expect(404);
  });

  it("deletes a draft, freeing its brands", async () => {
    await api().delete(`/v1/campaigns/${campaignId}`).set(as(people.admin)).expect(200);
    await api().get(`/v1/campaigns/${campaignId}`).set(as(people.viewer)).expect(404);
    const res = await api().post("/v1/campaigns/preview").set(as(people.admin)).send(settings).expect(200);
    expect(res.body.count).toBe(4);
  });
});
