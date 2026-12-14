// Checks the Claude provider against a local stand-in for the Messages API: no key or network needed.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AnthropicProvider } from "../src/index.js";

let server: Server;
let baseURL: string;
let lastBody: Record<string, unknown> = {};
let status = 200;

const read = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => resolve(body));
  });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    lastBody = JSON.parse(await read(req));
    res.setHeader("content-type", "application/json");
    if (status !== 200) {
      res.statusCode = status;
      res.end(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }));
      return;
    }
    res.end(
      JSON.stringify({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [
          { type: "text", text: "O" },
          { type: "text", text: "K" },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 21, output_tokens: 2, cache_read_input_tokens: 5, cache_creation_input_tokens: 0 },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("AnthropicProvider", () => {
  const provider = () => new AnthropicProvider({ apiKey: "sk-ant-test", baseURL, maxRetries: 0 });

  it("sends the request and maps text and usage", async () => {
    status = 200;
    const res = await provider().complete({
      model: "claude-haiku-5-5",
      system: "Be brief.",
      messages: [{ role: "user", content: "Reply with OK." }],
      maxTokens: 10,
    });
    expect(lastBody).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 10, system: "Be brief." });
    expect(res).toEqual({
      text: "OK",
      stopReason: "end_turn",
      usage: { inputTokens: 21, outputTokens: 2, cacheReadTokens: 5, cacheWriteTokens: 0 },
    });
  });

  it("surfaces API errors with their HTTP status", async () => {
    status = 529;
    await expect(
      provider().complete({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }], maxTokens: 5 }),
    ).rejects.toMatchObject({ status: 529 });
  });
});
