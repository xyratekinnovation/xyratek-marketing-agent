import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // The sweeps (send, inbox, draft) work across every workspace in the shared test database, so two test
    // files running at once can change each other's mailboxes. One file at a time.
    fileParallelism: false,
  },
});
