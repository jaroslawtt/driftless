import { database } from "~/libs/packages/database/database";
import { backfillDocumentSearchText } from "~/packages/documents/documents";

// `pnpm --filter @driftless/backend db:backfill-search-text` fills the
// search text, its hash and the search vector of documents written before
// migration 0013 (ADR-0018). Runs against DATABASE_URL (backend/.env); safe
// to run again.
try {
  const { updated } = await backfillDocumentSearchText({
    executor: database.client,
  });

  process.stdout.write(`Search text filled: ${String(updated)}\n`);
} finally {
  await database.close();
}
