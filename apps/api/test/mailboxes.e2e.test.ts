// Connecting a Gmail mailbox (with Google faked), its limit and removal, and starting and pausing a campaign.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The API reads these once, when it loads.
vi.hoisted(() => {
  process.env.GMAIL_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
  process.env.GMAIL_CLIENT_SECRET = "test-client-secret";
  process.env.MAILBOX_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
});

import { DEFAULT_STEPS, decryptSecret, schema } from "@xyratek/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;
const REDIRECT = "http://localhost:3000/mailboxes/callback";
const googleCalls: string[] = [];
const realFetch = globalThis.fetch;

function idToken(claims: Record<string, unknown>) {
  return `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
}

beforeAll(async () => {
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith("https://oauth2.googleapis.com/")) return realFetch(url, init);
    googleCalls.push(u);
    if (u.endsWith("/revoke")) return new Response("{}", { status: 200 });
    const code = new URLSearchParams(String(init?.body)).get("code");
    if (code === "bad-code-123") return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
    return new Response(
      JSON.stringify({
        access_token: "a",
        refresh_token: "the-refresh-token",
        scope: "openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly",
        id_token: idToken({ email: "Kishore@Xyratek.example", email_verified: true, name: "Kishore" }),
      }),
      { status: 200 },
    );
  });
  people = await createPeople();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(moduleRef.createNestApplication({ logger: false }));
  await app.init();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app?.close();
  await people?.cleanUp();
});

const as = (who: Person) => ({ authorization: `Bearer ${who.token}` });
const api = () => request(app.getHttpServer());
const stateFrom = (url: string) => new URL(url).searchParams.get("state")!;

describe("connecting a mailbox", () => {
  it("is possible once Google and the key are set, and shows no mailbox yet", async () => {
    const res = await api().get("/v1/mailboxes").set(as(people.viewer)).expect(200);
    expect(res.body).toEqual({ data: [], canConnect: true, missing: null, workspaceLimit: 15 });
  });

  it("gives admins a Google link asking to send and read mail, back to our own page only", async () => {
    await api()
      .post("/v1/mailboxes/connect-url")
      .set(as(people.growthManager))
      .send({ redirectUri: REDIRECT })
      .expect(403);
    await api()
      .post("/v1/mailboxes/connect-url")
      .set(as(people.admin))
      .send({ redirectUri: "https://evil.example/mailboxes/callback" })
      .expect(400);
    const res = await api()
      .post("/v1/mailboxes/connect-url")
      .set(as(people.admin))
      .send({ redirectUri: REDIRECT })
      .expect(200);
    const url = new URL(res.body.url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toContain("gmail.send");
    expect(url.searchParams.get("scope")).toContain("gmail.readonly");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT);
  });

  it("refuses a state from someone else or a tampered one, and Google's refusal", async () => {
    const mine = stateFrom(
      (await api().post("/v1/mailboxes/connect-url").set(as(people.admin)).send({ redirectUri: REDIRECT })).body.url,
    );
    await api()
      .post("/v1/mailboxes/complete")
      .set(as(people.admin))
      .send({ code: "good-code-123", state: `${mine}x`, redirectUri: REDIRECT })
      .expect(400);
    const bad = await api()
      .post("/v1/mailboxes/complete")
      .set(as(people.admin))
      .send({ code: "bad-code-123", state: mine, redirectUri: REDIRECT })
      .expect(400);
    expect(bad.body.error.message).toMatch(/Google refused the connection \(invalid_grant\)/);
  });

  it("connects, storing the token encrypted and never showing it", async () => {
    const state = stateFrom(
      (await api().post("/v1/mailboxes/connect-url").set(as(people.admin)).send({ redirectUri: REDIRECT })).body.url,
    );
    const res = await api()
      .post("/v1/mailboxes/complete")
      .set(as(people.admin))
      .send({ code: "good-code-123", state, redirectUri: REDIRECT })
      .expect(200);
    expect(res.body).toEqual({ email: "kishore@xyratek.example" });
    const [row] = await people.db
      .select()
      .from(schema.mailboxes)
      .where(eq(schema.mailboxes.workspaceId, people.workspaceId));
    expect(row!.refreshTokenEnc).not.toContain("the-refresh-token");
    expect(decryptSecret(row!.refreshTokenEnc, process.env.MAILBOX_TOKEN_KEY!)).toBe("the-refresh-token");
    const list = await api().get("/v1/mailboxes").set(as(people.viewer)).expect(200);
    expect(list.body.data[0]).toMatchObject({
      email: "kishore@xyratek.example",
      status: "connected",
      dailyLimit: 15,
      sent24h: 0,
    });
    expect(JSON.stringify(list.body)).not.toContain("refresh");
  });

  it("lets admins ask for a test email to the mailbox itself, only while it is connected", async () => {
    const [row] = await people.db
      .select()
      .from(schema.mailboxes)
      .where(eq(schema.mailboxes.workspaceId, people.workspaceId));
    await api().post(`/v1/mailboxes/${row!.id}/test`).set(as(people.growthManager)).expect(403);
    await api().post(`/v1/mailboxes/${row!.id}/test`).set(as(people.admin)).expect(200, { ok: true });
    const list = await api().get("/v1/mailboxes").set(as(people.viewer)).expect(200);
    expect(list.body.data[0].testRequestedAt).toEqual(expect.any(String));
    expect(list.body.data[0].testSentAt).toBeNull();
    await people.db.update(schema.mailboxes).set({ status: "error" }).where(eq(schema.mailboxes.id, row!.id));
    const refused = await api().post(`/v1/mailboxes/${row!.id}/test`).set(as(people.admin)).expect(409);
    expect(refused.body.error.message).toBe("Reconnect the mailbox first.");
    await people.db.update(schema.mailboxes).set({ status: "connected" }).where(eq(schema.mailboxes.id, row!.id));
  });

  it("lets admins change the limit (1 to 50) and disconnect, telling Google to forget it", async () => {
    const [row] = await people.db
      .select()
      .from(schema.mailboxes)
      .where(eq(schema.mailboxes.workspaceId, people.workspaceId));
    await api().patch(`/v1/mailboxes/${row!.id}`).set(as(people.admin)).send({ dailyLimit: 80 }).expect(400);
    await api().patch(`/v1/mailboxes/${row!.id}`).set(as(people.admin)).send({ dailyLimit: 10 }).expect(200);
    await api().delete(`/v1/mailboxes/${row!.id}`).set(as(people.growthManager)).expect(403);
    await api().delete(`/v1/mailboxes/${row!.id}`).set(as(people.admin)).expect(200);
    expect(googleCalls.at(-1)).toBe("https://oauth2.googleapis.com/revoke");
    expect((await api().get("/v1/mailboxes").set(as(people.viewer))).body.data).toEqual([]);
  });
});

describe("starting and pausing a campaign", () => {
  it("starts, pauses and resumes; never a campaign with nobody on it", async () => {
    const [k] = await people.db
      .insert(schema.campaigns)
      .values({
        workspaceId: people.workspaceId,
        name: "Empty",
        offer: "configurator",
        countries: ["IN"],
        tiers: ["A"],
        steps: DEFAULT_STEPS.configurator,
      })
      .returning();
    await api().post(`/v1/campaigns/${k!.id}/start`).set(as(people.admin)).expect(409);
    const [c] = await people.db
      .insert(schema.companies)
      .values({
        workspaceId: people.workspaceId,
        name: "Oak",
        domain: "oak-start.example",
        country: "IN",
        platform: "shopify",
      })
      .returning();
    const [l] = await people.db
      .insert(schema.leads)
      .values({ workspaceId: people.workspaceId, companyId: c!.id })
      .returning();
    await people.db.insert(schema.campaignLeads).values({
      workspaceId: people.workspaceId,
      campaignId: k!.id,
      companyId: c!.id,
      leadId: l!.id,
      position: 1,
      score: 80,
    });

    await api().post(`/v1/campaigns/${k!.id}/start`).set(as(people.reviewer)).expect(403);
    await api().post(`/v1/campaigns/${k!.id}/start`).set(as(people.growthManager)).expect(200, { updated: 1 });
    let row = (await people.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, k!.id)))[0]!;
    expect(row).toMatchObject({ status: "active" });
    expect(row.startedAt).not.toBeNull();
    expect(row.draftsRequestedAt).not.toBeNull();
    await api().post(`/v1/campaigns/${k!.id}/pause`).set(as(people.admin)).expect(200);
    await api().post(`/v1/campaigns/${k!.id}/pause`).set(as(people.admin)).expect(409);
    await api().post(`/v1/campaigns/${k!.id}/start`).set(as(people.admin)).expect(200);
    row = (await people.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, k!.id)))[0]!;
    expect(row.status).toBe("active");
    // A running campaign's brands can still be taken out.
    await api()
      .post(`/v1/campaigns/${k!.id}/brands`)
      .set(as(people.admin))
      .send({ companyIds: [c!.id], action: "remove" })
      .expect(200, { updated: 1 });
    const log = await api().get("/v1/audit?limit=20").set(as(people.admin)).expect(200);
    const words = log.body.data.map((e: { what: string }) => e.what);
    expect(words).toEqual(
      expect.arrayContaining([
        "Started a campaign",
        "Paused a campaign",
        "Resumed a campaign",
        "Connected a sending mailbox",
      ]),
    );
  });
});
