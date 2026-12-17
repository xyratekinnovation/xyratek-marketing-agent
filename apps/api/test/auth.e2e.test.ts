// Sign-in, roles and the team endpoints. Needs the database from .env, migrated and seeded.
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People, type Person } from "./people.js";

let app: INestApplication;
let people: People;

beforeAll(async () => {
  people = await createPeople();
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

describe("sign-in", () => {
  it("rejects an unknown session", async () => {
    const res = await api().get("/v1/me").set("authorization", "Bearer not-a-real-token").expect(401);
    expect(res.body.error.message).toBe("Your session has ended. Sign in again.");
  });

  it("accepts the session cookie the web app sets", async () => {
    const cookie = `better-auth.session_token=${encodeURIComponent(`${people.admin.token}.signature`)}`;
    const res = await api().get("/v1/me").set("cookie", cookie).expect(200);
    expect(res.body.email).toBe(people.admin.email);
  });

  it("tells you who you are and your role", async () => {
    const res = await api().get("/v1/me").set(as(people.reviewer)).expect(200);
    expect(res.body).toMatchObject({
      email: people.reviewer.email,
      workspace: { id: people.workspaceId, role: "reviewer" },
      workspaces: [{ id: people.workspaceId, role: "reviewer" }],
    });
  });

  it("refuses someone who belongs to no workspace", async () => {
    await api().get("/v1/me").set(as(people.outsider)).expect(403);
  });

  it("refuses a workspace you are not in", async () => {
    await api().get("/v1/me").set(as(people.viewer)).set("x-workspace-id", people.sampleViewer.userId).expect(403);
  });
});

describe("team", () => {
  it("shows members to everyone, with emails masked for viewers", async () => {
    const asAdmin = await api().get("/v1/team").set(as(people.admin)).expect(200);
    expect(asAdmin.body.members.map((m: { email: string }) => m.email)).toContain(people.viewer.email);

    const asViewer = await api().get("/v1/team").set(as(people.viewer)).expect(200);
    const emails = asViewer.body.members.map((m: { email: string; isYou: boolean }) => [m.email, m.isYou]);
    expect(emails).toContainEqual([people.viewer.email, true]); // their own stays visible
    expect(emails).toContainEqual(["a•••@example.com", false]); // the admin's is masked
  });

  it("lets only admins invite", async () => {
    await api().post("/v1/team/invitations").set(as(people.reviewer)).send({ email: "new@example.com" }).expect(403);
    await api().post("/v1/team/invitations").set(as(people.viewer)).send({ email: "new@example.com" }).expect(403);
  });

  it("invites, replaces and withdraws an invitation", async () => {
    const first = await api()
      .post("/v1/team/invitations")
      .set(as(people.admin))
      .send({ email: "  New.Person@Example.com ", role: "reviewer" })
      .expect(201);
    expect(first.body).toMatchObject({ email: "new.person@example.com", role: "reviewer" });

    // Inviting again replaces the open invitation, so the latest role applies.
    await api()
      .post("/v1/team/invitations")
      .set(as(people.admin))
      .send({ email: "new.person@example.com", role: "growth_manager" })
      .expect(201);
    let team = await api().get("/v1/team").set(as(people.admin)).expect(200);
    const open = team.body.invitations.filter((i: { email: string }) => i.email === "new.person@example.com");
    expect(open).toEqual([expect.objectContaining({ role: "growth_manager" })]);

    await api().delete(`/v1/team/invitations/${open[0].id}`).set(as(people.admin)).expect(204);
    team = await api().get("/v1/team").set(as(people.admin)).expect(200);
    expect(team.body.invitations.some((i: { email: string }) => i.email === "new.person@example.com")).toBe(false);
  });

  it("rejects a bad invitation", async () => {
    const res = await api()
      .post("/v1/team/invitations")
      .set(as(people.admin))
      .send({ email: "not-an-email", role: "boss" })
      .expect(400);
    expect(res.body.error.message).toMatch(/email/);
    expect(res.body.error.message).toMatch(/role/);
  });

  it("does not invite someone already in the workspace", async () => {
    await api().post("/v1/team/invitations").set(as(people.admin)).send({ email: people.viewer.email }).expect(409);
  });

  it("changes roles but always keeps an admin", async () => {
    await api()
      .patch(`/v1/team/members/${people.viewer.userId}`)
      .set(as(people.admin))
      .send({ role: "reviewer" })
      .expect(200);
    const me = await api().get("/v1/me").set(as(people.viewer)).expect(200);
    expect(me.body.workspace.role).toBe("reviewer");

    const res = await api()
      .patch(`/v1/team/members/${people.admin.userId}`)
      .set(as(people.admin))
      .send({ role: "viewer" })
      .expect(409);
    expect(res.body.error.message).toMatch(/at least one admin/);
    await api().delete(`/v1/team/members/${people.admin.userId}`).set(as(people.admin)).expect(409);
  });

  it("removes a member", async () => {
    await api().delete(`/v1/team/members/${people.reviewer.userId}`).set(as(people.admin)).expect(204);
    await api().get("/v1/me").set(as(people.reviewer)).expect(403);
  });
});
