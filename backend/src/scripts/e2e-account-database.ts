import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { like } from "drizzle-orm";
import { database } from "~/libs/packages/database/database";
import { userModel } from "~/packages/users/user.model";

// The database steps of `pnpm e2e:account` (ticket account/09), run
// on DATABASE_URL, which the runner points at driftless_test:
//   migrate                     brings the schema to the latest migration;
//   cleanup <tag> [directory]   deletes the throwaway users of one run (email
//                               prefix `e2e-account-<tag>-`); their
//                               documents and avatar rows go by cascade.
//                               Then removes the run's temporary
//                               ATTACHMENTS_DIR, only a directory the runner
//                               made (`driftless-e2e-account-…` under the
//                               system temporary directory). Nothing else.
const TEMPORARY_PREFIX = "driftless-e2e-account-";
const [command, tag, directory] = process.argv.slice(2);

const isRunDirectory = (path: string): boolean => {
  const absolute = resolve(path);

  return (
    dirname(absolute) === resolve(tmpdir()) &&
    basename(absolute).startsWith(TEMPORARY_PREFIX)
  );
};

try {
  if (command === "migrate") {
    await database.migrate(join(import.meta.dir, "../../drizzle"));
  } else if (command === "cleanup" && tag !== undefined && tag.length >= 8) {
    const removed = await database.client
      .delete(userModel)
      .where(like(userModel.email, `e2e-account-${tag}-%@example.com`))
      .returning({ id: userModel.id });

    process.stdout.write(
      `Throwaway users deleted: ${String(removed.length)}\n`,
    );

    if (directory !== undefined && isRunDirectory(directory)) {
      await rm(directory, { force: true, recursive: true });
      process.stdout.write("Temporary files directory removed.\n");
    }
  } else {
    throw new Error(
      "Usage: e2e-account-database.ts migrate | cleanup <tag> [directory]",
    );
  }
} finally {
  await database.close();
}
