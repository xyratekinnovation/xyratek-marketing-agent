// No database needed: a stand-in fails the way Drizzle does when a table is missing.
import type { Database } from "@xyratek/db";
import { describe, expect, it } from "vitest";
import { DbCallStore } from "../src/index.js";

const WS = "00000000-0000-4000-8000-000000000001";

function failingDb(code: string, message: string) {
  const cause = Object.assign(new Error(message), { code });
  const err = Object.assign(new Error('Failed query: insert into "model_calls" (...) values ($1, $2)\nparams: ...'), {
    cause,
  });
  return {
    transaction: async () => {
      throw err;
    },
  } as unknown as Database;
}

const record = {
  workspaceId: WS,
  purpose: "smoke_test",
  provider: "anthropic" as const,
  model: "claude-haiku-5-5",
  dataClass: "public" as const,
  status: "ok" as const,
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
  costMicroUsd: 1,
};

describe("DbCallStore errors", () => {
  it("leads with the database's reason and suggests migrating when the table is missing", async () => {
    const store = new DbCallStore(failingDb("42P01", 'relation "model_calls" does not exist'));
    await expect(store.record(record)).rejects.toThrow(
      'Could not save the model call record: relation "model_calls" does not exist. Run pnpm db:migrate.',
    );
    await expect(store.monthToDateMicroUsd(WS)).rejects.toThrow(/^Could not read this month's model spend: relation/);
  });

  it("gives no migrate hint for other errors", async () => {
    const store = new DbCallStore(failingDb("28P01", "password authentication failed"));
    await expect(store.record(record)).rejects.toThrow(
      /^Could not save the model call record: password authentication failed\.$/,
    );
  });
});
