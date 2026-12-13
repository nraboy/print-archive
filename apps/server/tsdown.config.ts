import { defineConfig } from "tsdown";

export default defineConfig({
  // Named entries keep every script at the top of dist/ (dist/migrate.mjs).
  entry: {
    index: "src/index.ts",
    migrate: "src/scripts/migrate.ts",
    "reset-admin-password": "src/scripts/reset-admin-password.ts",
    "restore-database": "src/scripts/restore-database.ts",
  },
  format: "esm",
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  // Bundle the workspace package (shipped as TypeScript source); keep real
  // npm dependencies external so native modules like better-sqlite3 load normally.
  deps: {
    alwaysBundle: [/^@print-archive\//],
  },
});
