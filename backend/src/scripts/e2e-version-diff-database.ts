import { join } from "node:path";
import { like } from "drizzle-orm";
import { database } from "~/libs/packages/database/database";
import { userModel } from "~/packages/users/user.model";

// The database steps of `pnpm e2e:version-diff` (ticket version-diff/05), run
// on DATABASE_URL, which the runner points at driftless_test:
//   migrate         brings the schema to the latest migration;
//   cleanup <tag>   deletes the throwaway users of one run (email prefix
//                   `e2e-version-diff-<tag>-`); their documents, sessions,
//                   versions and memberships go by cascade. Nothing else.
const [command, tag] = process.argv.slice(2);

try {
  if (command === "migrate") {
    await database.migrate(join(import.meta.dir, "../../drizzle"));
  } else if (command === "cleanup" && tag !== undefined && tag.length >= 8) {
    const removed = await database.client
      .delete(userModel)
      .where(like(userModel.email, `e2e-version-diff-${tag}-%@example.com`))
      .returning({ id: userModel.id });

    process.stdout.write(
      `Throwaway users deleted: ${String(removed.length)}\n`,
    );
  } else {
    throw new Error(
      "Usage: e2e-version-diff-database.ts migrate | cleanup <tag>",
    );
  }
} finally {
  await database.close();
}
