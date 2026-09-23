import { join } from "node:path";
import { afterAll } from "bun:test";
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

// Imported only after the swap: the config package reads the environment once,
// when it is first imported.
const { database } = await import("~/libs/packages/database/database");

await database.migrate(join(import.meta.dir, "drizzle"));

afterAll(async () => {
  await database.close();
});
