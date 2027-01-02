// The review queue: who may review, the order and checks shown, approving (with and without edits, and the
// rules on edits), rejecting with each kind of reason, writing again, reopening, the menu count, isolation.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DEFAULT_STEPS, EMAIL_FOOTER, fillTemplate, SAMPLE_WORKSPACE_ID, schema } from "@xyratek/db";
import { and, eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
let campaignId = "";
const msg: Record<string, string> = {};
const lead: Record<string, string> = {};
const company: Record<string, string> = {};
const campaignLead: Record<string, string> = {};

async function brand(name: string, position: number, opts: { emailStatus?: "valid" | "risky" } = {}) {
  const ws = people.workspaceId;
  const [c] = await people.db
    .insert(schema.companies)
    .values({ workspaceId: ws, name, domain: `${name.toLowerCase()}.example`, country: "IN", platform: "shopify" })
    .returning();
  const [l] = await people.db
    .insert(schema.leads)
    .values({ workspaceId: ws, companyId: c!.id, status: "drafted" })
    .returning();
  const [p] = await people.db
    .insert(schema.contacts)
    .values({
      workspaceId: ws,
      companyId: c!.id,
      name: `Asha ${name}`,
      title: "Founder",
      email: `asha@${c!.domain}`,
      emailStatus: opts.emailStatus ?? "valid",
      lawfulBasis: "legitimate_interest",
      basisNote: "Imported from Apollo export",
    })
    .returning();
  const [cl] = await people.db
    .insert(schema.campaignLeads)
    .values({ workspaceId: ws, campaignId, companyId: c!.id, leadId: l!.id, position, score: 80 })
    .returning();
  const body = `Hi {first_name},\n\n{brand} sells sofas in 14 fabrics.${EMAIL_FOOTER}`;
  const values = { firstName: "Asha", brand: name, senderName: "Kishore" };
  const [m] = await people.db
    .insert(schema.messages)
    .values({
      workspaceId: ws,
      campaignId,
      campaignLeadId: cl!.id,
      companyId: c!.id,
      contactId: p!.id,
      step: 0,
      subjectTemplate: "Sofas at {brand}",
      bodyTemplate: body,
      subject: fillTemplate("Sofas at {brand}", values),
      body: fillTemplate(body, values),
      citations: [{ signalId: "s", label: `${name} sofas in 14 fabrics`, sourceUrl: `https://${c!.domain}` }],
      model: "template-v1",
    })
    .returning();
  msg[name] = m!.id;
  lead[name] = l!.id;
  company[name] = c!.id;
  campaignLead[name] = cl!.id;
}

beforeAll(async () => {
  people = await createPeople();
  const [k] = await people.db
    .insert(schema.campaigns)
    .values({
      workspaceId: people.workspaceId,
      name: "Furniture India",
      offer: "configurator",
      countries: ["IN"],
      tiers: ["A", "B"],
      steps: DEFAULT_STEPS.configurator,
    })
    .returning();
  campaignId = k!.id;
  await brand("Oak", 2);
  await brand("Teak", 1, { emailStatus: "risky" });
  await brand("Pine", 3);
  await brand("Ash", 4);
  await brand("Elm", 5);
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
const status = async (name: string) =>
  (await people.db.select().from(schema.messages).where(eq(schema.messages.id, msg[name]!)))[0];

describe("the review queue", () => {
  it("is for reviewers, growth managers and admins; everyone sees the count", async () => {
    await api().get("/v1/review").set(as(people.viewer)).expect(403);
    await api().get("/v1/review").set(as(people.reviewer)).expect(200);
    const n = await api().get("/v1/review/count").set(as(people.viewer)).expect(200);
    expect(n.body).toEqual({ waiting: 5 });
  });

  it("lists emails in contact order with the brand, person, findings and checks", async () => {
    const res = await api().get(`/v1/review?campaignId=${campaignId}`).set(as(people.reviewer)).expect(200);
    expect(res.body.total).toBe(5);
    expect(res.body.data.map((x: { brand: string }) => x.brand)).toEqual(["Teak", "Oak", "Pine", "Ash", "Elm"]);
    const teak = res.body.data[0];
    expect(teak).toMatchObject({
      campaignName: "Furniture India",
      stepGoal: DEFAULT_STEPS.configurator[0]!.goal,
      tier: "A",
      contact: { name: "Asha Teak", title: "Founder", email: "asha@teak.example" },
      subject: "Sofas at Teak",
    });
    expect(teak.body).toMatch(/^Hi Asha,\n\nTeak sells sofas/);
    expect(teak.checks).toEqual([
      { ok: false, label: "Email may bounce (risky). Check it before approving." },
      { ok: true, label: "Lawful basis: legitimate interest (Imported from Apollo export)" },
      { ok: true, label: "Not on the do-not-contact list" },
      { ok: true, label: "Opt-out line is in place" },
    ]);
  });

  it("approves an email as it is, moves the lead on, and only once", async () => {
    await api().post(`/v1/messages/${msg.Oak}/approve`).set(as(people.viewer)).send({}).expect(403);
    await api().post(`/v1/messages/${msg.Oak}/approve`).set(as(people.reviewer)).send({}).expect(200);
    expect(await status("Oak")).toMatchObject({ status: "approved", edited: false });
    const [l] = await people.db.select().from(schema.leads).where(eq(schema.leads.id, lead.Oak!));
    expect(l!.status).toBe("approved");
    await api().post(`/v1/messages/${msg.Oak}/approve`).set(as(people.reviewer)).send({}).expect(409);
    expect((await api().get("/v1/review/count").set(as(people.viewer))).body.waiting).toBe(4);
  });

  it("approves an edited email, but not one that drops the opt-out line or keeps a placeholder", async () => {
    const original = (await status("Pine"))!.body;
    const noOptOut = await api()
      .post(`/v1/messages/${msg.Pine}/approve`)
      .set(as(people.reviewer))
      .send({ body: "Hi Asha, short and sweet. Kishore" })
      .expect(400);
    expect(noOptOut.body.error.message).toMatch(/Keep the last line/);
    await api()
      .post(`/v1/messages/${msg.Pine}/approve`)
      .set(as(people.reviewer))
      .send({ body: original.replace("Hi Asha", "Hi {first_name}") })
      .expect(400);
    await api()
      .post(`/v1/messages/${msg.Pine}/approve`)
      .set(as(people.growthManager))
      .send({ subject: "Your 14 sofa fabrics", body: original.replace("sells sofas", "offers sofas") })
      .expect(200);
    expect(await status("Pine")).toMatchObject({
      status: "approved",
      edited: true,
      subject: "Your 14 sofa fabrics",
    });
  });

  it("rejects with a reason; not a fit takes the brand out; do not contact also blocks the domain", async () => {
    await api()
      .post(`/v1/messages/${msg.Teak}/reject`)
      .set(as(people.reviewer))
      .send({ reason: "wrong_facts", note: "Asha said they stopped selling sofas" })
      .expect(200);
    expect(await status("Teak")).toMatchObject({ status: "rejected", reviewReason: "wrong_facts" });
    await api()
      .post(`/v1/messages/${msg.Ash}/reject`)
      .set(as(people.reviewer))
      .send({ reason: "not_a_fit" })
      .expect(200);
    const [ash] = await people.db
      .select()
      .from(schema.campaignLeads)
      .where(eq(schema.campaignLeads.id, campaignLead.Ash!));
    expect(ash!.status).toBe("removed");
    await api()
      .post(`/v1/messages/${msg.Elm}/reject`)
      .set(as(people.reviewer))
      .send({ reason: "do_not_contact" })
      .expect(200);
    const blocked = await people.db
      .select()
      .from(schema.suppressions)
      .where(
        and(eq(schema.suppressions.workspaceId, people.workspaceId), eq(schema.suppressions.value, "elm.example")),
      );
    expect(blocked).toHaveLength(1);
    await api().post(`/v1/messages/${msg.Oak}/reject`).set(as(people.reviewer)).send({ reason: "bad" }).expect(400);

    const log = await api().get("/v1/audit?limit=30").set(as(people.admin)).expect(200);
    const words = log.body.data.map((e: { what: string }) => e.what);
    expect(words).toContain("Rejected an email: facts wrong or unsupported");
    expect(words).toContain("Approved an email after editing it");
    expect(JSON.stringify(log.body)).not.toContain("stopped selling sofas");
  });

  it("reopens a reviewed email unless its brand is out, and writes again on request", async () => {
    await api().post(`/v1/messages/${msg.Teak}/reopen`).set(as(people.reviewer)).expect(200);
    expect(await status("Teak")).toMatchObject({ status: "drafted", reviewReason: null });
    await api().post(`/v1/messages/${msg.Ash}/reopen`).set(as(people.reviewer)).expect(409);
    await api().post(`/v1/messages/${msg.Teak}/redraft`).set(as(people.reviewer)).expect(200);
    expect(await status("Teak")).toBeUndefined();
    expect((await api().get("/v1/review/count").set(as(people.viewer))).body.waiting).toBe(0);
  });

  it("lists follow-ups for brands already emailed, stops them when the emails end, and lets a brand be taken out", async () => {
    const ws = people.workspaceId;
    await people.db
      .update(schema.messages)
      .set({ status: "sent", sentAt: new Date() })
      .where(eq(schema.messages.id, msg.Elm!));
    await people.db
      .update(schema.campaignLeads)
      .set({ status: "in_sequence" })
      .where(eq(schema.campaignLeads.id, campaignLead.Elm!));
    const [first] = await people.db.select().from(schema.messages).where(eq(schema.messages.id, msg.Elm!));
    const [follow] = await people.db
      .insert(schema.messages)
      .values({
        workspaceId: ws,
        campaignId,
        campaignLeadId: campaignLead.Elm!,
        companyId: company.Elm!,
        contactId: first!.contactId,
        step: 1,
        subject: "Re: Sofas at Elm",
        body: first!.body,
        model: "template-v1",
      })
      .returning();
    const res = await api().get(`/v1/review?campaignId=${campaignId}`).set(as(people.reviewer)).expect(200);
    expect(res.body.data.find((x: { id: string }) => x.id === follow!.id)).toMatchObject({
      step: 1,
      stepGoal: DEFAULT_STEPS.configurator[1]!.goal,
      subject: "Re: Sofas at Elm",
    });

    // The brand replied: its emails ended, so the follow-up is not reviewed.
    await people.db
      .update(schema.campaignLeads)
      .set({ status: "finished" })
      .where(eq(schema.campaignLeads.id, campaignLead.Elm!));
    expect((await api().get("/v1/review/count").set(as(people.viewer))).body.waiting).toBe(0);
    const stopped = await api()
      .post(`/v1/messages/${follow!.id}/approve`)
      .set(as(people.reviewer))
      .send({})
      .expect(409);
    expect(stopped.body.error.message).toMatch(/emails have stopped/);

    // Taken out by hand, and put back: it returns to its sequence, not to the start.
    await people.db
      .update(schema.campaignLeads)
      .set({ status: "in_sequence" })
      .where(eq(schema.campaignLeads.id, campaignLead.Elm!));
    const brands = (action: string) =>
      api()
        .post(`/v1/campaigns/${campaignId}/brands`)
        .set(as(people.growthManager))
        .send({ companyIds: [company.Elm], action })
        .expect(200);
    await brands("remove");
    const clOf = async () =>
      (await people.db.select().from(schema.campaignLeads).where(eq(schema.campaignLeads.id, campaignLead.Elm!)))[0]!;
    expect((await clOf()).status).toBe("removed");
    expect(await people.db.select().from(schema.messages).where(eq(schema.messages.id, follow!.id))).toEqual([]);
    await brands("restore");
    expect((await clOf()).status).toBe("in_sequence");
  });

  it("keeps other workspaces out: their count is their own", async () => {
    await api().post(`/v1/messages/${msg.Pine}/reopen`).set(as(people.sampleViewer)).expect(403);
    const theirs = await people.db
      .select({ id: schema.messages.id })
      .from(schema.messages)
      .innerJoin(schema.campaignLeads, eq(schema.campaignLeads.id, schema.messages.campaignLeadId))
      .where(
        and(
          eq(schema.messages.workspaceId, SAMPLE_WORKSPACE_ID),
          eq(schema.messages.status, "drafted"),
          inArray(schema.campaignLeads.status, ["planned", "in_sequence"]),
        ),
      );
    const res = await api().get("/v1/review/count").set(as(people.sampleViewer)).expect(200);
    expect(res.body.waiting).toBe(theirs.length);
  });
});
