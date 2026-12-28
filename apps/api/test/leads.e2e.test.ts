// Leads and Company 360: filters, sorting, paging, masking for viewers, actions, export and the audit trail.
// Needs the database from .env, migrated. Works in a throwaway workspace.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { SAMPLE_WORKSPACE_ID, schema } from "@xyratek/db";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
const ids: Record<string, { company: string; lead: string }> = {};

beforeAll(async () => {
  people = await createPeople();
  const ws = people.workspaceId;
  const brands = [
    {
      name: "Oak & Weave",
      domain: "oakweave.example",
      country: "IN",
      category: "Furniture",
      tier: "A",
      offer: "configurator",
      fit: [92, 40, 30],
    },
    {
      name: "Gleam Rings",
      domain: "gleam.example",
      country: "GB",
      category: "Jewellery",
      tier: "B",
      offer: "site3d",
      fit: [60, 75, 20],
    },
    {
      name: "Snack Box",
      domain: "snackbox.example",
      country: "AE",
      category: "Snacks",
      tier: "C",
      offer: "automation",
      fit: [5, 10, 55],
    },
  ] as const;
  for (const b of brands) {
    const [c] = await people.db
      .insert(schema.companies)
      .values({
        workspaceId: ws,
        name: b.name,
        domain: b.domain,
        country: b.country,
        category: b.category,
        platform: "shopify",
      })
      .returning();
    const [l] = await people.db
      .insert(schema.leads)
      .values({ workspaceId: ws, companyId: c!.id, tier: b.tier, recommendedOffer: b.offer, status: "qualified" })
      .returning();
    const offers = ["configurator", "site3d", "automation"] as const;
    // An older, lower score first: only the latest counts.
    await people.db.insert(schema.leadScores).values({
      workspaceId: ws,
      leadId: l!.id,
      offer: b.offer,
      score: 1,
      reasons: [],
      modelVersion: "old",
      createdAt: new Date(Date.now() - 86_400_000),
    });
    await people.db.insert(schema.leadScores).values(
      offers.map((offer, i) => ({
        workspaceId: ws,
        leadId: l!.id,
        offer,
        score: b.fit[i]!,
        reasons: [{ text: `Reason for ${offer}` }],
        modelVersion: "rules-v1",
      })),
    );
    ids[b.name] = { company: c!.id, lead: l!.id };
  }
  await people.db.insert(schema.contacts).values({
    workspaceId: ws,
    companyId: ids["Oak & Weave"]!.company,
    name: "Asha Rao",
    title: "Founder",
    email: "asha@oakweave.example",
    emailStatus: "valid",
    lawfulBasis: "legitimate_interest",
  });
  await people.db.insert(schema.signals).values({
    workspaceId: ws,
    companyId: ids["Oak & Weave"]!.company,
    label: "New sofa range",
    detail: "12 fabrics",
    sourceUrl: "https://oakweave.example/sofas",
    seenAt: new Date(),
    supports: ["configurator"],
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
const names = (body: { data: { name: string }[] }) => body.data.map((r) => r.name);

describe("GET /v1/leads", () => {
  it("lists leads best fit first, using the latest score for the recommended offer", async () => {
    const res = await api().get("/v1/leads").set(as(people.viewer)).expect(200);
    expect(res.body.total).toBe(3);
    expect(names(res.body)).toEqual(["Oak & Weave", "Gleam Rings", "Snack Box"]);
    expect(res.body.data[0]).toMatchObject({
      fit: { configurator: 92, site3d: 40, automation: 30 },
      tier: "A",
      doNotContact: false,
    });
  });

  it("filters, searches, sorts and pages", async () => {
    expect(names((await api().get("/v1/leads?country=GB").set(as(people.viewer))).body)).toEqual(["Gleam Rings"]);
    expect(names((await api().get("/v1/leads?tier=C").set(as(people.viewer))).body)).toEqual(["Snack Box"]);
    expect(names((await api().get("/v1/leads?q=jewel").set(as(people.viewer))).body)).toEqual(["Gleam Rings"]);
    expect(names((await api().get("/v1/leads?q=%25").set(as(people.viewer))).body)).toEqual([]);
    expect(names((await api().get("/v1/leads?sort=name").set(as(people.viewer))).body)).toEqual([
      "Gleam Rings",
      "Oak & Weave",
      "Snack Box",
    ]);
    const page = await api().get("/v1/leads?limit=1&offset=1").set(as(people.viewer)).expect(200);
    expect(page.body).toMatchObject({ total: 3, limit: 1, offset: 1 });
    expect(names(page.body)).toEqual(["Gleam Rings"]);
    const past = await api().get("/v1/leads?limit=1&offset=10").set(as(people.viewer)).expect(200);
    expect(past.body).toMatchObject({ total: 3, data: [] });
    await api().get("/v1/leads?country=US").set(as(people.viewer)).expect(400);
  });
});

describe("GET /v1/companies/:id", () => {
  it("shows the full record, with emails masked for viewers", async () => {
    const id = ids["Oak & Weave"]!.company;
    const asViewer = await api().get(`/v1/companies/${id}`).set(as(people.viewer)).expect(200);
    expect(asViewer.body.contacts[0]).toMatchObject({ name: "Asha Rao", email: "a•••@oakweave.example" });
    expect(asViewer.body.signals[0]).toMatchObject({
      label: "New sofa range",
      sourceUrl: "https://oakweave.example/sofas",
    });
    expect(asViewer.body.leads[0].scores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ offer: "configurator", score: 92, reasons: ["Reason for configurator"] }),
      ]),
    );
    const asReviewer = await api().get(`/v1/companies/${id}`).set(as(people.reviewer)).expect(200);
    expect(asReviewer.body.contacts[0].email).toBe("asha@oakweave.example");
    await api().get("/v1/companies/00000000-0000-4000-8000-000000000999").set(as(people.viewer)).expect(404);
  });
});

describe("website check", () => {
  it("lets editors ask for a check once, shown on the company", async () => {
    const id = ids["Gleam Rings"]!.company;
    await api().post(`/v1/companies/${id}/website-check`).set(as(people.reviewer)).expect(403);
    expect(
      (await api().post(`/v1/companies/${id}/website-check`).set(as(people.growthManager)).expect(202)).body,
    ).toEqual({ updated: 1 });
    expect((await api().post(`/v1/companies/${id}/website-check`).set(as(people.admin)).expect(202)).body).toEqual({
      updated: 0,
    });
    const company = await api().get(`/v1/companies/${id}`).set(as(people.viewer)).expect(200);
    expect(company.body.websiteCheck).toEqual({ checkedAt: null, status: null, note: null, requested: true });
    expect(company.body.timeline.map((t: { text: string }) => t.text)).toContain("Website check asked for");
    await api()
      .post("/v1/companies/00000000-0000-4000-8000-000000000999/website-check")
      .set(as(people.admin))
      .expect(404);
  });
});

describe("lead actions and export", () => {
  it("lets only admins and growth managers act", async () => {
    const body = { leadIds: [ids["Snack Box"]!.lead], action: "do_not_contact" };
    await api().post("/v1/leads/actions").set(as(people.reviewer)).send(body).expect(403);
    await api().post("/v1/leads/export").set(as(people.viewer)).send({}).expect(403);
  });

  it("assigns and unassigns", async () => {
    const leadIds = [ids["Oak & Weave"]!.lead, ids["Gleam Rings"]!.lead];
    const res = await api()
      .post("/v1/leads/actions")
      .set(as(people.growthManager))
      .send({ leadIds, action: "assign_to_me" })
      .expect(200);
    expect(res.body.updated).toBe(2);
    const list = await api().get("/v1/leads?sort=name").set(as(people.viewer));
    expect(list.body.data[0]).toMatchObject({ name: "Gleam Rings", ownerName: "growth" });
    await api()
      .post("/v1/leads/actions")
      .set(as(people.admin))
      .send({ leadIds: [leadIds[0]], action: "unassign" })
      .expect(200);
  });

  it("marks a brand do not contact through the suppression list", async () => {
    const lead = ids["Snack Box"]!.lead;
    await api()
      .post("/v1/leads/actions")
      .set(as(people.admin))
      .send({ leadIds: [lead], action: "do_not_contact" })
      .expect(200);
    await api()
      .post("/v1/leads/actions")
      .set(as(people.admin))
      .send({ leadIds: [lead], action: "do_not_contact" })
      .expect(200); // twice is fine
    const [s] = await people.db
      .select()
      .from(schema.suppressions)
      .where(
        and(eq(schema.suppressions.workspaceId, people.workspaceId), eq(schema.suppressions.value, "snackbox.example")),
      );
    expect(s).toMatchObject({ kind: "domain" });
    const company = await api().get(`/v1/companies/${ids["Snack Box"]!.company}`).set(as(people.viewer));
    expect(company.body.doNotContact).toBe(true);
    const marked = company.body.timeline.filter((t: { text: string }) => t.text === "Marked do not contact");
    expect(marked).toHaveLength(1); // the second press changed nothing, so it is not recorded
  });

  it("refuses unknown leads and bad actions", async () => {
    await api()
      .post("/v1/leads/actions")
      .set(as(people.admin))
      .send({ leadIds: ["00000000-0000-4000-8000-000000000999"], action: "unassign" })
      .expect(404);
    await api()
      .post("/v1/leads/actions")
      .set(as(people.admin))
      .send({ leadIds: [ids["Snack Box"]!.lead], action: "delete" })
      .expect(400);
  });

  it("exports the filtered list as CSV without contact details, and records it", async () => {
    const res = await api().post("/v1/leads/export").set(as(people.growthManager)).send({ country: "IN" }).expect(200);
    expect(res.body.rows).toBe(1);
    const lines = res.body.csv.trim().split("\r\n");
    expect(lines[0]).toMatch(/^Brand,Domain,Country/);
    expect(lines[1]).toMatch(/^Oak & Weave,oakweave.example,IN/);
    expect(res.body.csv).not.toContain("asha");
    const audit = await people.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.workspaceId, people.workspaceId));
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        "leads.exported",
        "lead.assigned",
        "lead.unassigned",
        "company.do_not_contact",
        "company.crawl_requested",
      ]),
    );
    expect(audit.find((a) => a.action === "leads.exported")!.data).toEqual({ rows: 1, filters: { country: "IN" } });
  });

  it("keeps workspaces apart", async () => {
    const res = await api().get("/v1/leads").set(as(people.sampleViewer)).expect(200);
    expect(res.body.data.map((r: { id: string }) => r.id)).not.toContain(ids["Oak & Weave"]!.lead);
    await api().get(`/v1/companies/${ids["Oak & Weave"]!.company}`).set(as(people.sampleViewer)).expect(404);
    // An admin here cannot touch another workspace's lead: row-level security hides it.
    const [other] = await people.db
      .select({ id: schema.leads.id })
      .from(schema.leads)
      .where(eq(schema.leads.workspaceId, SAMPLE_WORKSPACE_ID))
      .limit(1);
    if (other) {
      await api()
        .post("/v1/leads/actions")
        .set(as(people.admin))
        .send({ leadIds: [other.id], action: "do_not_contact" })
        .expect(404);
    }
  });
});
