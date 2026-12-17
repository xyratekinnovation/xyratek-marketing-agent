// End-to-end tests: the real app against the database from .env (run pnpm db:migrate and db:seed first).
import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_WORKSPACE_ID } from "@xyratek/db";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/setup.js";
import { createPeople, type People } from "./people.js";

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

describe("health", () => {
  it("reports the process is up", async () => {
    const res = await request(app.getHttpServer()).get("/health").expect(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("reports the database is reachable", async () => {
    const res = await request(app.getHttpServer()).get("/health/ready").expect(200);
    expect(res.body).toEqual({ status: "ok", checks: { database: "ok" } });
  });
});

describe("request ids", () => {
  it("makes one when the caller sends none", async () => {
    const res = await request(app.getHttpServer()).get("/health");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps a well-formed incoming id", async () => {
    const res = await request(app.getHttpServer()).get("/health").set("x-request-id", "proxy-abc-123");
    expect(res.headers["x-request-id"]).toBe("proxy-abc-123");
  });

  it("replaces a malformed incoming id", async () => {
    const res = await request(app.getHttpServer()).get("/health").set("x-request-id", "bad id; drop table");
    expect(res.headers["x-request-id"]).not.toBe("bad id; drop table");
  });
});

describe("errors", () => {
  it("uses the standard error shape, with the request id", async () => {
    const res = await request(app.getHttpServer()).get("/v1/nothing-here").set("x-request-id", "req-404").expect(404);
    expect(res.body).toEqual({ error: { code: "not_found", message: expect.any(String), requestId: "req-404" } });
  });
});

describe("GET /v1/services", () => {
  it("needs a signed-in person", async () => {
    const res = await request(app.getHttpServer()).get("/v1/services").expect(401);
    expect(res.body.error).toMatchObject({ code: "unauthorized", message: "Sign in to continue." });
  });

  it("lists the workspace's services, lead offers first", async () => {
    const res = await request(app.getHttpServer())
      .get("/v1/services")
      .set("authorization", `Bearer ${people.sampleViewer.token}`)
      .set("x-workspace-id", SAMPLE_WORKSPACE_ID)
      .expect(200);
    const services = res.body.data as {
      name: string;
      offer: string | null;
      isLeadOffer: boolean;
      proofPoints: string[];
    }[];
    expect(services.length).toBeGreaterThanOrEqual(3);
    const leads = services.filter((s) => s.isLeadOffer);
    expect(leads.map((s) => s.offer).sort()).toEqual(["automation", "configurator", "site3d"]);
    expect(services.slice(0, leads.length).every((s) => s.isLeadOffer)).toBe(true);
    expect(leads.every((s) => s.proofPoints.length > 0)).toBe(true);
  });
});
