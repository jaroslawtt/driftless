import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// `pnpm e2e:account` (ticket account/09): the account scenario (ADR-0024)
// with two real browser contexts against servers started here, on ports of
// their own, never the owner's dev server on 3000. The backend runs on
// driftless_test and sends its mail to Mailpit from `docker compose up -d`
// (SMTP 1025; the test reads the links through its HTTP API on 8025); the
// frontend is `next dev`. Not part of `pnpm test`, the gate or CI.
const ROOT = join(import.meta.dirname, "../..");
const BACKEND = join(ROOT, "backend");
const FRONTEND = join(ROOT, "frontend");
const FRONTEND_PORT = Number(process.env["E2E_FRONTEND_PORT"] ?? 3100);
const BACKEND_PORT = Number(process.env["E2E_BACKEND_PORT"] ?? 3101);
const FRONTEND_ORIGIN = `http://127.0.0.1:${String(FRONTEND_PORT)}`;
const BACKEND_ORIGIN = `http://127.0.0.1:${String(BACKEND_PORT)}`;

const envFile = join(BACKEND, ".env");

if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];

if (!testDatabaseUrl?.endsWith("_test")) {
  throw new Error(
    "TEST_DATABASE_URL must be set in backend/.env and name a database ending in _test.",
  );
}

// One tag per run, shared with the workers through the environment (they
// load this file again): the throwaway users' emails carry it, and the
// teardown deletes only those. The migration runs once, before the servers.
const isMainProcess = process.env["E2E_RUN_TAG"] === undefined;

process.env["E2E_RUN_TAG"] ??= crypto.randomUUID().slice(0, 8);
// The files of the run (the avatars) live in a directory of its own, removed
// by the teardown; the backend gets it as ATTACHMENTS_DIR.
process.env["E2E_ATTACHMENTS_DIR"] ??= mkdtempSync(
  join(tmpdir(), "driftless-e2e-account-"),
);
const attachmentsDirectory = process.env["E2E_ATTACHMENTS_DIR"];
process.env["E2E_BACKEND_ORIGIN"] = BACKEND_ORIGIN;
process.env["E2E_FRONTEND_ORIGIN"] = FRONTEND_ORIGIN;

if (isMainProcess) {
  execFileSync(
    "bun",
    ["run", "src/scripts/e2e-account-database.ts", "migrate"],
    {
      cwd: BACKEND,
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
      stdio: "inherit",
    },
  );
}

export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.ts",
  outputDir: "results/artifacts",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  globalTeardown: "./global-teardown.ts",
  use: { baseURL: FRONTEND_ORIGIN, trace: "retain-on-failure" },
  webServer: [
    {
      command: "bun run src/scripts/e2e-backend.ts",
      cwd: BACKEND,
      env: {
        ATTACHMENTS_DIR: attachmentsDirectory,
        DATABASE_URL: testDatabaseUrl,
        FRONTEND_ORIGIN,
        HISTORY_RESTORE_ENABLED: "true",
        PORT: String(BACKEND_PORT),
        SMTP_HOST: process.env["E2E_SMTP_HOST"] ?? "127.0.0.1",
        SMTP_PORT: process.env["E2E_SMTP_PORT"] ?? "1025",
      },
      url: `${BACKEND_ORIGIN}/auth/me`,
      // A 401 is an answer: the server is up.
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
      reuseExistingServer: false,
      // Includes the wait for the cleaners' advisory locks (e2e-backend.ts).
      timeout: 150_000,
    },
    {
      command: `pnpm exec next dev -p ${String(FRONTEND_PORT)} -H 127.0.0.1`,
      cwd: FRONTEND,
      env: {
        API_BASE_URL: BACKEND_ORIGIN,
        COLLABORATION_URL: `ws://127.0.0.1:${String(BACKEND_PORT)}`,
      },
      url: `${FRONTEND_ORIGIN}/sign-in`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
