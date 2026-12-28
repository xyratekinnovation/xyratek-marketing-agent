// CSV imports end to end: preview saves nothing, import saves once, a second import adds nothing twice,
// roles, the do-not-contact list, the audit entry and workspace isolation.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { schema } from "@xyratek/db";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;

beforeAll(async () => {
  people = await createPeople();
  await people.db.insert(schema.suppressions).values({
    workspaceId: people.workspaceId,
    kind: "domain",
    value: "blocked-brand.example",
    reason: "test",
  });
  await people.db.insert(schema.companies).values({
    workspaceId: people.workspaceId,
    name: "Already Here",
    domain: "already.example",
    country: "IN",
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

const csv = [
  "Company Name,Website,Country,Category,Full Name,Job Title,Email",
  "Teak Line,https://www.teakline.example,India,Furniture,Meera Iyer,Founder,meera@teakline.example",
  "Teak Line,teakline.example,India,Furniture,Arjun Das,Ops lead,arjun@teakline.example",
  "Ivory Arch,ivoryarch.example,UK,Decor,Tom Hill,Founder,tom@ivoryarch.example",
  "Already Here,already.example,India,Kitchen,,,",
  "Blocked,blocked-brand.example,UAE,,,,",
  "No Site,,India,,,,",
].join("\n");
const body = { fileName: "fair.csv", csv, sourceNote: "Trade fair visitor list, Dec 2026" };

const count = async (table: typeof schema.companies | typeof schema.contacts | typeof schema.leads) =>
  (await people.db.select().from(table).where(eq(table.workspaceId, people.workspaceId))).length;

describe("CSV import", () => {
  it("previews without saving, guessing the columns", async () => {
    const res = await api().post("/v1/imports/preview").set(as(people.growthManager)).send(body).expect(200);
    expect(res.body.mapping).toMatchObject({
      name: 0,
      website: 1,
      country: 2,
      category: 3,
      contactName: 4,
      contactTitle: 5,
      contactEmail: 6,
    });
    expect(res.body.summary).toEqual({
      rows: 6,
      newBrands: 2,
      existingBrands: 1,
      skipped: 2,
      newContacts: 3,
      blockedContacts: 1,
    });
    // Skipped rows and rows with notes come first.
    expect(res.body.rows[0].status).toBe("skipped");
    expect(await count(schema.companies)).toBe(1);
  });

  it("lets only admins and growth managers import, and needs a source", async () => {
    await api().post("/v1/imports/preview").set(as(people.reviewer)).send(body).expect(403);
    await api().post("/v1/imports").set(as(people.viewer)).send(body).expect(403);
    const res = await api()
      .post("/v1/imports/preview")
      .set(as(people.admin))
      .send({ ...body, sourceNote: "" })
      .expect(400);
    expect(res.body.error.message).toMatch(/where this list came from/);
    await api()
      .post("/v1/imports/preview")
      .set(as(people.admin))
      .send({ ...body, mapping: { name: 0 } })
      .expect(400);
  });

  it("imports brands, leads and contacts, filling blanks on existing brands", async () => {
    const res = await api().post("/v1/imports").set(as(people.growthManager)).send(body).expect(200);
    expect(res.body).toMatchObject({ summary: { newBrands: 2, newContacts: 3 }, updatedBrands: 1 });
    expect(await count(schema.companies)).toBe(3);
    expect(await count(schema.contacts)).toBe(3);
    const [teak] = await people.db
      .select()
      .from(schema.companies)
      .where(
        and(eq(schema.companies.workspaceId, people.workspaceId), eq(schema.companies.domain, "teakline.example")),
      );
    expect(teak).toMatchObject({ name: "Teak Line", country: "IN", category: "Furniture", source: "csv:fair.csv" });
    const [already] = await people.db
      .select()
      .from(schema.companies)
      .where(and(eq(schema.companies.workspaceId, people.workspaceId), eq(schema.companies.domain, "already.example")));
    expect(already!.category).toBe("Kitchen");
    const [tom] = await people.db
      .select()
      .from(schema.contacts)
      .where(
        and(eq(schema.contacts.workspaceId, people.workspaceId), eq(schema.contacts.email, "tom@ivoryarch.example")),
      );
    expect(tom).toMatchObject({ lawfulBasis: "blocked_consent_required", emailStatus: "unverified" });
    expect(tom!.basisNote).toMatch(/^Imported from fair.csv on \d{4}-\d{2}-\d{2}\. Source: Trade fair visitor list/);
    const leads = await api().get("/v1/leads?q=teak").set(as(people.viewer)).expect(200);
    expect(leads.body.data[0]).toMatchObject({ name: "Teak Line", status: "discovered" });
  });

  it("adds nothing twice when the same file is imported again", async () => {
    const res = await api().post("/v1/imports").set(as(people.admin)).send(body).expect(200);
    expect(res.body.summary).toMatchObject({ newBrands: 0, existingBrands: 3, newContacts: 0 });
    expect(await count(schema.companies)).toBe(3);
    expect(await count(schema.contacts)).toBe(3);
    expect(await count(schema.leads)).toBe(2);
  });

  it("records each import with counts only", async () => {
    const audit = await people.db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.workspaceId, people.workspaceId), eq(schema.auditLog.action, "leads.imported")));
    expect(audit).toHaveLength(2);
    // The first import added the brands; the second added nothing.
    expect(audit.map((a) => a.data).sort((x, y) => Number(y.newBrands) - Number(x.newBrands))[0]).toMatchObject({
      file: "fair.csv",
      newBrands: 2,
      newContacts: 3,
    });
    expect(JSON.stringify(audit.map((a) => a.data))).not.toMatch(/meera|tom@|Trade fair/i);
  });

  it("treats another workspace's brands as new here", async () => {
    const res = await api()
      .post("/v1/imports/preview")
      .set(as(people.admin))
      .send({ ...body, csv: "Brand,Website,Country\nSomething,chakraframes.example,India" })
      .expect(200);
    expect(res.body.summary).toMatchObject({ newBrands: 1, existingBrands: 0 });
  });

  it("refuses files that are empty or too long", async () => {
    await api()
      .post("/v1/imports/preview")
      .set(as(people.admin))
      .send({ ...body, csv: "Brand,Website\n" })
      .expect(400);
    const big = ["Brand,Website,Country", ...Array.from({ length: 5001 }, (_, i) => `B${i},b${i}.example,IN`)].join(
      "\n",
    );
    const res = await api()
      .post("/v1/imports/preview")
      .set(as(people.admin))
      .send({ ...body, csv: big })
      .expect(400);
    expect(res.body.error.message).toMatch(/5001 rows/);
  });
});
