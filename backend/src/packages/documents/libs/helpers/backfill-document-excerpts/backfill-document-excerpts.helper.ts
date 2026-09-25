import { getDocumentExcerpt } from "@shared/index";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { documentModel } from "../../../document.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type Properties = {
  batchSize?: number;
  executor: DatabaseExecutor;
  // Limits the run to one owner's documents; tests use it to stay off rows
  // that other runs on driftless_test are writing.
  ownerId?: string;
};

const DEFAULT_BATCH_SIZE = 100;

// Fills `excerpt` for documents saved before the column existed: rows whose
// excerpt is '' and whose content has at least one block. Idempotent: a
// second run finds only rows whose text really is empty and changes
// nothing. Walks the table by id in batches, so it never holds more than
// one batch of content in memory. Each UPDATE matches the version it read
// and a still-empty excerpt: a save in between wrote its own excerpt and
// wins. updated_at is left alone, so list order does not change.
const backfillDocumentExcerpts = async ({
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
        version: documentModel.version,
      })
      .from(documentModel)
      .where(
        and(
          eq(documentModel.excerpt, ""),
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
      const excerpt = getDocumentExcerpt(row.content);

      if (excerpt === "") {
        continue;
      }

      const written = await executor
        .update(documentModel)
        .set({ excerpt })
        .where(
          and(
            eq(documentModel.id, row.id),
            eq(documentModel.version, row.version),
            eq(documentModel.excerpt, ""),
          ),
        )
        .returning({ id: documentModel.id });

      updated += written.length;
    }

    afterId = last.id;
  }
};

export { backfillDocumentExcerpts };
