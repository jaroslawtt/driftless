import { Database } from "./database.package";
import { config } from "~/libs/packages/config/config";

// This barrel reads the config package, which reads Bun.env. drizzle-kit runs
// *.model.ts in Node, so models import drizzle-orm directly, never this file.
const database = new Database({ url: config.database.url });

export { database };
