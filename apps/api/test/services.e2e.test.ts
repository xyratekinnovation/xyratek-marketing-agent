// Services and ICPs: who may change them, rule validation, the match preview and the audit trail.
// Needs the database from .env, migrated. Works in a throwaway workspace.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { loadTargeting, SAMPLE_WORKSPACE_ID, schema } from "@xyratek/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;

beforeAll(async () => {
  people = await createPeople();
  // Three fictional brands to preview rules against.
  await people.db.insert(schema.companies).values(
    [
      {
        name: "Oak & Weave",
        domain: "oakweave.example",
        country: "IN",
        category: "Furniture",
        platform: "shopify",
        variantsPerProduct: 8,
        typicalOrderValue: 38000,
      },
      {
        name: "Gleam Rings",
        domain: "gleam.example",
        country: "GB",
        category: "Jewellery",
        platform: "woocommerce",
        variantsPerProduct: 2,
        typicalOrderValue: 240,
      },
      { name: "Snack Box", domain: "snackbox.example", country: "AE", category: "Snacks", platform: "unknown" },
    ].map((c) => ({ ...c, workspaceId: people.workspaceId }) as typeof schema.companies.$inferInsert),
  );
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

describe("services and ICPs", () => {
  let serviceId: string;
  let icpId: string;

  it("lets admins and growth managers add a service, not reviewers or viewers", async () => {
    const body = {
      name: "3D product configurator",
      offer: "configurator",
      isLeadOffer: true,
      proofPoints: ["Sofa demo", "Sofa demo"],
    };
    await api().post("/v1/services").set(as(people.reviewer)).send(body).expect(403);
    await api().post("/v1/services").set(as(people.viewer)).send(body).expect(403);
    const res = await api().post("/v1/services").set(as(people.growthManager)).send(body).expect(201);
    expect(res.body).toMatchObject({
      name: body.name,
      offer: "configurator",
      proofPoints: ["Sofa demo"],
      active: true,
      icps: [],
    });
    serviceId = res.body.id;
  });

  it("refuses unknown fields and bad values", async () => {
    const res = await api().patch(`/v1/services/${serviceId}`).set(as(people.admin)).send({ nmae: "x" }).expect(400);
    expect(res.body.error.message).toMatch(/nmae/);
    await api().patch(`/v1/services/${serviceId}`).set(as(people.admin)).send({ startingPriceInr: -5 }).expect(400);
    await api().patch(`/v1/services/${serviceId}`).set(as(people.admin)).send({}).expect(400);
    await api()
      .patch("/v1/services/00000000-0000-4000-8000-000000000999")
      .set(as(people.admin))
      .send({ pitch: "x" })
      .expect(404);
  });

  it("adds an ICP with checked rules, dropping empty ones", async () => {
    const bad = await api()
      .post(`/v1/services/${serviceId}/icps`)
      .set(as(people.admin))
      .send({ name: "Typo", rules: { minOrderValu: 5000 } })
      .expect(400);
    expect(bad.body.error.message).toMatch(/minOrderValu/);
    await api()
      .post(`/v1/services/${serviceId}/icps`)
      .set(as(people.admin))
      .send({ name: "Range", rules: { monthlyOrders: { min: 900, max: 100 } } })
      .expect(400);

    const res = await api()
      .post(`/v1/services/${serviceId}/icps`)
      .set(as(people.admin))
      .send({
        name: "Furniture and jewellery",
        rules: {
          countries: ["IN", "GB"],
          categories: ["furniture", "jewellery"],
          minVariantsPerProduct: 4,
          requiredSignals: [],
          excludeDomains: ["https://www.Existing-Client.example/about"],
        },
      })
      .expect(201);
    expect(res.body.rules).toEqual({
      countries: ["IN", "GB"],
      categories: ["furniture", "jewellery"],
      minVariantsPerProduct: 4,
      excludeDomains: ["existing-client.example"],
    });
    icpId = res.body.id;
  });

  it("previews which companies fit, without saving", async () => {
    const res = await api()
      .post("/v1/icps/preview")
      .set(as(people.viewer))
      .send({ rules: { countries: ["IN", "GB"], categories: ["furniture", "jewellery"], minVariantsPerProduct: 4 } })
      .expect(200);
    expect(res.body).toMatchObject({ total: 3, matching: 1, matchingWithUnknowns: 0 });
    expect(res.body.examples.map((e: { name: string }) => e.name)).toEqual(["Oak & Weave"]);
    expect(res.body.nearMisses).toEqual([
      expect.objectContaining({ name: "Gleam Rings", failed: ["2 variants per product, needs 4 or more"] }),
    ]);
  });

  it("lists services with their ICPs, and agents see only active ones", async () => {
    const list = await api().get("/v1/services").set(as(people.viewer)).expect(200);
    expect(list.body.data[0].icps.map((i: { id: string }) => i.id)).toEqual([icpId]);

    let targeting = await loadTargeting(people.db, people.workspaceId);
    expect(targeting.map((t) => t.icps.length)).toEqual([1]);

    await api().patch(`/v1/icps/${icpId}`).set(as(people.growthManager)).send({ active: false }).expect(200);
    targeting = await loadTargeting(people.db, people.workspaceId);
    expect(targeting[0]!.icps).toEqual([]);

    await api().patch(`/v1/services/${serviceId}`).set(as(people.admin)).send({ active: false }).expect(200);
    expect(await loadTargeting(people.db, people.workspaceId)).toEqual([]);
  });

  it("records every change in the audit log, without the text", async () => {
    const rows = await people.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.workspaceId, people.workspaceId));
    expect(rows.map((r) => r.action).sort()).toEqual([
      "icp.created",
      "icp.updated",
      "service.created",
      "service.updated",
    ]);
    const created = rows.find((r) => r.action === "service.created")!;
    expect(created).toMatchObject({ actorType: "user", actorId: people.growthManager.userId, entityId: serviceId });
    expect(JSON.stringify(rows.map((r) => r.data))).not.toContain("Sofa demo");
  });

  it("keeps each workspace's services apart", async () => {
    const res = await api().get("/v1/services").set(as(people.sampleViewer)).expect(200);
    expect(res.body.data.map((s: { id: string }) => s.id)).not.toContain(serviceId);
    await api().patch(`/v1/icps/${icpId}`).set(as(people.sampleViewer)).send({ active: true }).expect(403);

    // An admin here cannot reach another workspace's ICP: row-level security hides it.
    const [sampleIcp] = await people.db
      .select({ id: schema.icps.id })
      .from(schema.icps)
      .where(eq(schema.icps.workspaceId, SAMPLE_WORKSPACE_ID))
      .limit(1);
    if (sampleIcp) {
      await api().patch(`/v1/icps/${sampleIcp.id}`).set(as(people.admin)).send({ name: "Taken over" }).expect(404);
    }
  });
});
