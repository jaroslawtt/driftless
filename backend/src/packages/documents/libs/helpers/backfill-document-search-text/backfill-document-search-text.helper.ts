import { and, asc, eq, gt, sql } from "drizzle-orm";
import { documentModel } from "../../../document.model";
import {
  getDocumentSearchFields,
  getSearchVector,
} from "../get-document-search-fields/get-document-search-fields.helper";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type Properties = {
  batchSize?: number;
  executor: DatabaseExecutor;
  // Limits the run to one owner's documents; tests use it to stay off rows
  // that other runs on driftless_test are writing.
  ownerId?: string;
};

const DEFAULT_BATCH_SIZE = 50;

// Fills `search_text`, `search_text_hash` and `search_vector` for documents
// written before migration 0013 (ADR-0018, decision 3): rows whose hash is
// '' and whose content has at least one block. Idempotent: a second run
// finds no such row. Walks the table by id in batches, so it never holds
// more than one batch of content in memory. Each UPDATE matches the version
// it read and a still-empty hash: a room write in between stored its own
// text and wins. `updated_at` and `version` are left alone.
const backfillDocumentSearchText = async ({
  batchSize = DEFAULT_BATCH_SIZE,
  executor,
  ownerId,
}: Properties): Promise<{ updated: number }> => {
  let afterId: null | string = null;
  let updated = 0;

  for (;;) {
    const rows = await executor
      .select({
        id: documentModel.id,
        content: documentModel.content,
        title: documentModel.title,
        version: documentModel.version,
      })
      .from(documentModel)
      .where(
        and(
          eq(documentModel.searchTextHash, ""),
          sql`${documentModel.content} -> 'content' <> '[]'::jsonb`,
          afterId === null ? undefined : gt(documentModel.id, afterId),
          ownerId === undefined
            ? undefined
            : eq(documentModel.ownerId, ownerId),
        ),
      )
      .orderBy(asc(documentModel.id))
      .limit(batchSize);

    const last = rows.at(-1);

    if (last === undefined) {
      return { updated };
    }

    for (const row of rows) {
      const search = getDocumentSearchFields(row);
      const written = await executor
        .update(documentModel)
        .set({
          ...search,
          searchVector: getSearchVector(row.title, search.searchText),
        })
        .where(
          and(
            eq(documentModel.id, row.id),
            eq(documentModel.version, row.version),
            eq(documentModel.searchTextHash, ""),
          ),
        )
        .returning({ id: documentModel.id });

      updated += written.length;
    }

    afterId = last.id;
  }
};

export { backfillDocumentSearchText };
