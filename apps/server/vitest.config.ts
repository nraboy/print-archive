import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "server",
    environment: "node",
    globalSetup: ["./test/global-setup.ts"],
    // Never pick up a developer's real data directories.
    env: { NODE_ENV: "test" },
  },
});
