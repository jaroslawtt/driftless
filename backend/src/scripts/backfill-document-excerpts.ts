import { database } from "~/libs/packages/database/database";
import { backfillDocumentExcerpts } from "~/packages/documents/documents";

// One-off: `pnpm --filter @driftless/backend db:backfill-excerpts` fills
// documents.excerpt for rows saved before migration 0004 added it. Runs
// against DATABASE_URL (backend/.env); safe to run again.
try {
  const { updated } = await backfillDocumentExcerpts({
    executor: database.client,
  });

  process.stdout.write(`Excerpts filled: ${String(updated)}\n`);
} finally {
  await database.close();
}
