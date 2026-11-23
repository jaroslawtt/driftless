import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "bun:test";
import postgres from "postgres";
import {
  isTestDatabaseUrl,
  TEST_DATABASE_SUFFIX,
} from "~/libs/helpers/helpers";

// Preloaded by bunfig.toml before every `bun test` run started in backend/.
// Tests must never touch the working database, so DATABASE_URL is replaced
// with TEST_DATABASE_URL before anything reads the config package, and the
// test database is brought up to the latest migration. The database barrel
// repeats the name check for runs that skip this preload.
const testDatabaseUrl = process.env["TEST_DATABASE_URL"];

if (!testDatabaseUrl) {
  throw new Error(
    "TEST_DATABASE_URL is not set. Copy backend/.env.example to backend/.env and run `docker compose up -d`.",
  );
}

if (!isTestDatabaseUrl(testDatabaseUrl)) {
  throw new Error(
    `TEST_DATABASE_URL must point at a database whose name ends with "${TEST_DATABASE_SUFFIX}": tests write to it.`,
  );
}

process.env["DATABASE_URL"] = testDatabaseUrl;

// A developer's backend/.env may switch the strict history mode on
// (ADR-0017, decision 6) to try restore by hand. The suites' clients speak the
// transitional protocol, which strict mode refuses with 426, so the preload
// pins the mode off; a test that needs strict mode builds its own service or
// process with the flag set explicitly.
process.env["HISTORY_RESTORE_ENABLED"] = "false";

// Web publishing (ADR-0029, decision 15) ships off. The suites exercise the
// routes, so the preload pins it on whatever backend/.env says; the test of
// the off case builds its own controller.
process.env["WEB_PUBLISHING_ENABLED"] = "true";

// Mail (ADR-0024, decision 2): the mailer barrel picks the in-memory mailer
// under NODE_ENV=test; the SMTP variables are cleared as well, so a developer's
// backend/.env with Mailpit settings reaches no test.
delete process.env["SMTP_HOST"];
delete process.env["SMTP_PORT"];

// Google sign-in (ADR-0026, decision 10) is off in the suites whatever
// backend/.env says; a test that needs it builds its own service on the fake
// provider.
delete process.env["GOOGLE_CLIENT_ID"];
delete process.env["GOOGLE_CLIENT_SECRET"];
delete process.env["GOOGLE_ISSUER"];

// The files of attachments (ADR-0022) go to a directory of this run, never to
// backend/.data or whatever backend/.env names.
const attachmentsDirectory = mkdtempSync(join(tmpdir(), "driftless-test-"));

process.env["ATTACHMENTS_DIR"] = attachmentsDirectory;

// Imported only after the swap: the config package reads the environment once,
// when it is first imported.
const { database } = await import("~/libs/packages/database/database");

// driftless_test is shared by every worktree. Two runs that start together
// would both see an unmigrated database and race on CREATE TABLE, so the
// migrate step is serialized with a session-level advisory lock held on its
// own single connection (a pooled client could unlock on another session).
const MIGRATION_LOCK_KEY = 5_005_001;
const lockConnection = postgres(testDatabaseUrl, {
  max: 1,
  onnotice: () => {},
});

try {
  await lockConnection`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY})`;

  // First evidence for a lock wait that makes a request time out: Postgres
  // logs every wait longer than deadlock_timeout, naming who is waited for.
  // The database name is an identifier, so it is quoted, not bound. Idempotent,
  // and under the migration lock so two starting runs do not update the row at once.
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1);

  const quotedName = `"${databaseName.replace(/"/g, "$&$&")}"`;

  await lockConnection.unsafe(
    `ALTER DATABASE ${quotedName} SET log_lock_waits = on`,
  );
  await database.migrate(join(import.meta.dir, "drizzle"));
} finally {
  await lockConnection`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`;
  await lockConnection.end();
}

afterAll(async () => {
  await rm(attachmentsDirectory, { force: true, recursive: true });
  await database.close();
});
