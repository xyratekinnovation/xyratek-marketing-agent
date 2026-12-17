// Checks the Gemini provider against a local stand-in for the Gemini API: no key or network needed.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GeminiProvider, ProviderUnavailable } from "../src/index.js";

let server: Server;
let baseUrl: string;
let last: { url?: string; body: Record<string, unknown> } = { body: {} };
let status = 200;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      last = { url: req.url, body: JSON.parse(raw || "{}") };
      res.setHeader("content-type", "application/json");
      res.statusCode = status;
      if (status !== 200) {
        res.end(
          JSON.stringify({ error: { code: status, message: "Resource exhausted", status: "RESOURCE_EXHAUSTED" } }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          candidates: [{ content: { role: "model", parts: [{ text: "OK" }] }, finishReason: "STOP" }],
          usageMetadata: {
            promptTokenCount: 40,
            cachedContentTokenCount: 10,
            candidatesTokenCount: 3,
            thoughtsTokenCount: 5,
          },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const gemini = (tier: "free" | "paid" = "free") =>
  new GeminiProvider({ apiKey: "test-key", tier, maxRequestsPerMinute: 100, baseUrl });

describe("GeminiProvider", () => {
  it("marks the free tier as training on inputs, and the paid tier as not", () => {
    expect(gemini("free")).toMatchObject({ free: true, trainsOnInputs: true });
    expect(gemini("paid")).toMatchObject({ free: false, trainsOnInputs: false });
  });

  it("sends the request and maps text and usage", async () => {
    status = 200;
    const res = await gemini().complete({
      model: "gemini-3.1-flash-lite",
      system: "Be brief.",
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello" },
        { role: "user", content: "Reply with OK." },
      ],
      maxTokens: 10,
    });
    expect(last.url).toContain("gemini-3.1-flash-lite:generateContent");
    expect(last.body).toMatchObject({
      contents: [{ role: "user" }, { role: "model" }, { role: "user", parts: [{ text: "Reply with OK." }] }],
      systemInstruction: { parts: [{ text: "Be brief." }] },
      generationConfig: { maxOutputTokens: 10 },
    });
    expect(res).toEqual({
      text: "OK",
      stopReason: "STOP",
      usage: { inputTokens: 30, outputTokens: 8, cacheReadTokens: 10, cacheWriteTokens: 0 },
    });
  });

  it("reports quota errors as unavailable, so the gateway can fall back", async () => {
    status = 429;
    await expect(
      gemini().complete({ model: "gemini-3.1-flash-lite", messages: [{ role: "user", content: "hi" }], maxTokens: 5 }),
    ).rejects.toBeInstanceOf(ProviderUnavailable);
  });
});
