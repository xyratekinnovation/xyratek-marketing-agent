// The Inbox: who may read replies, the filters, sorting and what each sort does, the count, and isolation.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DEFAULT_STEPS, schema } from "@xyratek/db";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
const reply: Record<string, string> = {};
const lead: Record<string, string> = {};

beforeAll(async () => {
  people = await createPeople();
  const ws = people.workspaceId;
  const [k] = await people.db
    .insert(schema.campaigns)
    .values({
      workspaceId: ws,
      name: "Furniture",
      offer: "configurator",
      countries: ["IN"],
      tiers: ["A"],
      steps: DEFAULT_STEPS.configurator,
      status: "active",
    })
    .returning();
  let n = 0;
  for (const [name, kind] of [
    ["Oak", "reply"],
    ["Teak", "reply"],
    ["Pine", "auto_reply"],
    ["Ash", "bounce"],
  ] as const) {
    n++;
    const [c] = await people.db
      .insert(schema.companies)
      .values({
        workspaceId: ws,
        name,
        domain: `${name.toLowerCase()}-inbox.example`,
        country: "IN",
        platform: "shopify",
      })
      .returning();
    const [l] = await people.db
      .insert(schema.leads)
      .values({ workspaceId: ws, companyId: c!.id, status: "replied" })
      .returning();
    const [p] = await people.db
      .insert(schema.contacts)
      .values({
        workspaceId: ws,
        companyId: c!.id,
        name: `Priya ${name}`,
        email: `priya@${c!.domain}`,
        lawfulBasis: "legitimate_interest",
      })
      .returning();
    const [cl] = await people.db
      .insert(schema.campaignLeads)
      .values({
        workspaceId: ws,
        campaignId: k!.id,
        companyId: c!.id,
        leadId: l!.id,
        position: n,
        score: 80,
        status: "finished",
      })
      .returning();
    const [m] = await people.db
      .insert(schema.messages)
      .values({
        workspaceId: ws,
        campaignId: k!.id,
        campaignLeadId: cl!.id,
        companyId: c!.id,
        contactId: p!.id,
        step: 0,
        status: "sent",
        subject: `Sofas at ${name}`,
        body: "Hi Priya",
        model: "template-v1",
      })
      .returning();
    const [r] = await people.db
      .insert(schema.replies)
      .values({
        workspaceId: ws,
        messageId: m!.id,
        companyId: c!.id,
        contactId: p!.id,
        providerMessageId: `r-${name}`,
        providerThreadId: `th-${name}`,
        kind,
        fromEmail: `priya@${c!.domain}`,
        subject: `Re: Sofas at ${name}`,
        bodyText: `Reply from ${name}`,
        receivedAt: new Date(Date.UTC(2027, 0, 5, 6, n)),
      })
      .returning();
    reply[name] = r!.id;
    lead[name] = l!.id;
  }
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

describe("the inbox", () => {
  it("is read by reviewers, growth managers and admins; everyone sees the count", async () => {
    await api().get("/v1/inbox").set(as(people.viewer)).expect(403);
    expect((await api().get("/v1/inbox/count").set(as(people.viewer)).expect(200)).body).toEqual({ toSort: 2 });
  });

  it("shows replies to sort by default, with our email beside them, newest first", async () => {
    const res = await api().get("/v1/inbox").set(as(people.reviewer)).expect(200);
    expect(res.body.toSort).toBe(2);
    expect(res.body.data.map((r: { brand: string }) => r.brand)).toEqual(["Teak", "Oak"]);
    expect(res.body.data[0]).toMatchObject({
      kind: "reply",
      contactName: "Priya Teak",
      campaignName: "Furniture",
      bodyText: "Reply from Teak",
      ourSubject: "Sofas at Teak",
      threadId: "th-Teak",
    });
    const auto = await api().get("/v1/inbox?show=automatic").set(as(people.reviewer)).expect(200);
    expect(auto.body.data.map((r: { brand: string }) => r.brand)).toEqual(["Ash", "Pine"]);
    await api().get("/v1/inbox?show=nonsense").set(as(people.reviewer)).expect(400);
  });

  it("sorts replies, closes the lead for not interested, and blocks the address for opt out", async () => {
    await api().post(`/v1/replies/${reply.Oak}/sort`).set(as(people.viewer)).send({ as: "interested" }).expect(403);
    await api().post(`/v1/replies/${reply.Oak}/sort`).set(as(people.reviewer)).send({ as: "interested" }).expect(200);
    expect(
      (await api().get("/v1/inbox?show=interested").set(as(people.reviewer))).body.data.map(
        (r: { brand: string }) => r.brand,
      ),
    ).toEqual(["Oak"]);

    await api()
      .post(`/v1/replies/${reply.Teak}/sort`)
      .set(as(people.growthManager))
      .send({ as: "not_interested" })
      .expect(200);
    const [teak] = await people.db.select().from(schema.leads).where(eq(schema.leads.id, lead.Teak!));
    expect(teak!.status).toBe("closed");
    expect((await api().get("/v1/inbox/count").set(as(people.viewer))).body.toSort).toBe(0);

    // Corrected to an opt-out: the address goes on the do-not-contact list.
    await api().post(`/v1/replies/${reply.Teak}/sort`).set(as(people.admin)).send({ as: "opt_out" }).expect(200);
    const blocked = await people.db
      .select()
      .from(schema.suppressions)
      .where(
        and(
          eq(schema.suppressions.workspaceId, people.workspaceId),
          eq(schema.suppressions.value, "priya@teak-inbox.example"),
        ),
      );
    expect(blocked).toHaveLength(1);
    await api().post(`/v1/replies/${reply.Teak}/sort`).set(as(people.admin)).send({ as: "maybe" }).expect(400);

    const log = await api().get("/v1/audit?limit=10").set(as(people.admin)).expect(200);
    const words = log.body.data.map((e: { what: string }) => e.what);
    expect(words).toEqual(expect.arrayContaining(["Sorted a reply as interested", "Sorted a reply as opt out"]));
    expect(JSON.stringify(log.body)).not.toContain("Reply from");
  });

  it("keeps other workspaces out", async () => {
    await api().post(`/v1/replies/${reply.Oak}/sort`).set(as(people.sampleViewer)).send({ as: "later" }).expect(403);
  });
});
