import { join } from "node:path";
import { like } from "drizzle-orm";
import { database } from "~/libs/packages/database/database";
import { userModel } from "~/packages/users/user.model";

// The database steps of `pnpm e2e:full-text-search` (ticket
// full-text-search/05), run on DATABASE_URL, which the runner points at
// driftless_test:
//   migrate         brings the schema to the latest migration;
//   cleanup <tag>   deletes the throwaway users of one run (email prefix
//                   `e2e-full-text-search-<tag>-`); their documents, sessions
//                   and memberships go by cascade. Nothing else.
const [command, tag] = process.argv.slice(2);

try {
  if (command === "migrate") {
    await database.migrate(join(import.meta.dir, "../../drizzle"));
  } else if (command === "cleanup" && tag !== undefined && tag.length >= 8) {
    const removed = await database.client
      .delete(userModel)
      .where(like(userModel.email, `e2e-full-text-search-${tag}-%@example.com`))
      .returning({ id: userModel.id });

    process.stdout.write(
      `Throwaway users deleted: ${String(removed.length)}\n`,
    );
  } else {
    throw new Error(
      "Usage: e2e-full-text-search-database.ts migrate | cleanup <tag>",
    );
  }
} finally {
  await database.close();
}
