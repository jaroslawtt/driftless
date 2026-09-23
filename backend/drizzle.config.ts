import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit executes this file in Node, not Bun: it may not import the
// config package or the database barrel (both read Bun.env), and Node does
// not load backend/.env on its own. Variables already set in the shell win
// over the file.
const ENV_FILE = ".env";

if (existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}

const databaseUrl = process.env["DATABASE_URL"];

if (!databaseUrl) {
  throw new Error(
    "DATABASE_URL is not set. Copy backend/.env.example to backend/.env.",
  );
}

// drizzle-kit reads the default export; there is no named alternative.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/packages/**/*.model.ts",
  out: "./drizzle",
  dbCredentials: { url: databaseUrl },
  strict: true,
  verbose: true,
});
