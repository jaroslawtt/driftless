import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// `pnpm e2e:dark-theme` (ticket dark-theme/06): every screen in both themes,
// the WCAG contrast of the visible text and the first frame, against servers
// started here on ports of their own, never the owner's dev server on 3000.
// The backend runs the strict history mode (HISTORY_RESTORE_ENABLED=true) for
// this process only, on driftless_test. The frontend is a production build
// (`next build`, then `next start`): its service worker precaches everything
// the offline shell needs, which `next dev` does not (it loads chunks the
// shell never names and reloads in a loop offline), and its first frame is
// the one users get. A production build takes only a wss: COLLABORATION_URL,
// so `tls-relay.ts` puts a certificate made for the run in front of the
// backend's websocket. Not part of `pnpm test`, the gate or CI.
const ROOT = join(import.meta.dirname, "../..");
const BACKEND = join(ROOT, "backend");
const FRONTEND = join(ROOT, "frontend");
const FRONTEND_PORT = Number(process.env["E2E_FRONTEND_PORT"] ?? 3100);
const BACKEND_PORT = Number(process.env["E2E_BACKEND_PORT"] ?? 3101);
const FRONTEND_ORIGIN = `http://127.0.0.1:${String(FRONTEND_PORT)}`;
const BACKEND_ORIGIN = `http://127.0.0.1:${String(BACKEND_PORT)}`;
const TLS_PORT = Number(process.env["E2E_TLS_PORT"] ?? 3103);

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
process.env["E2E_BACKEND_ORIGIN"] = BACKEND_ORIGIN;
process.env["E2E_FRONTEND_ORIGIN"] = FRONTEND_ORIGIN;

if (isMainProcess) {
  execFileSync(
    "bun",
    ["run", "src/scripts/e2e-dark-theme-database.ts", "migrate"],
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
  timeout: 600_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  globalTeardown: "./global-teardown.ts",
  use: {
    baseURL: FRONTEND_ORIGIN,
    trace: "retain-on-failure",
    // Only the offline screens' contexts let the worker in.
    serviceWorkers: "block",
  },
  webServer: [
    {
      command: "bun run src/scripts/e2e-backend.ts",
      cwd: BACKEND,
      env: {
        DATABASE_URL: testDatabaseUrl,
        FRONTEND_ORIGIN,
        HISTORY_RESTORE_ENABLED: "true",
        PORT: String(BACKEND_PORT),
      },
      url: `${BACKEND_ORIGIN}/auth/me`,
      // A 401 is an answer: the server is up.
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
      reuseExistingServer: false,
      // Includes the wait for the cleaners' advisory locks (e2e-backend.ts).
      timeout: 150_000,
    },
    {
      command: `bun run e2e/dark-theme/tls-relay.ts ${String(TLS_PORT)} ${String(BACKEND_PORT)}`,
      cwd: ROOT,
      url: `https://127.0.0.1:${String(TLS_PORT)}/auth/me`,
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `pnpm run build && pnpm exec next start -p ${String(FRONTEND_PORT)} -H 127.0.0.1`,
      cwd: FRONTEND,
      env: {
        API_BASE_URL: BACKEND_ORIGIN,
        COLLABORATION_URL: `wss://127.0.0.1:${String(TLS_PORT)}`,
      },
      url: `${FRONTEND_ORIGIN}/sign-in`,
      reuseExistingServer: false,
      timeout: 600_000,
    },
  ],
});
