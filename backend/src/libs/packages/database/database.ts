import { Database } from "./database.package";
import {
  isTestDatabaseUrl,
  TEST_DATABASE_SUFFIX,
} from "~/libs/helpers/helpers";
import { config } from "~/libs/packages/config/config";

// Second guard next to the one in bun-test.setup.ts: that preload runs only
// when `bun test` starts in backend/ and reads its bunfig.toml. A run that
// skips it (another cwd or --config) would reach this barrel with whatever
// DATABASE_URL the shell or backend/.env holds — the working database.
if (Bun.env["NODE_ENV"] === "test" && !isTestDatabaseUrl(config.database.url)) {
  throw new Error(
    `Refusing to connect: NODE_ENV is "test" but DATABASE_URL does not name a database ending with "${TEST_DATABASE_SUFFIX}". Run backend tests with \`pnpm --filter @driftless/backend test\`.`,
  );
}

// This barrel reads the config package, which reads Bun.env. drizzle-kit runs
// *.model.ts in Node, so models import drizzle-orm directly, never this file.
const database = new Database({ url: config.database.url });

export { database };
export { type Database } from "./database.package";
export { type DatabaseExecutor } from "./libs/types/types";
