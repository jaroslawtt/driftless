import { DocumentVersionKind } from "@shared/index";
import { and, eq } from "drizzle-orm";
import { documentVersionModel } from "../../../document-version.model";
import { prepareDocumentSnapshot } from "../prepare-document-snapshot/prepare-document-snapshot.helper";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { documentModel } from "~/packages/documents/document.model";

// The caller holds the parent row lock (or has just inserted that row).
// Counter zero, rather than the presence of a baseline, prevents recreating
// history removed later by the automatic retention policy.
const ensureDocumentBaseline = async (
  executor: DatabaseExecutor,
  document: { id: string; content: unknown },
): Promise<void> => {
  const snapshot = prepareDocumentSnapshot(document.content);
  const [row] = await executor
    .update(documentModel)
    .set({ lastHistorySequence: 1 })
    .where(
      and(
        eq(documentModel.id, document.id),
        eq(documentModel.lastHistorySequence, 0),
      ),
    )
    .returning({ generation: documentModel.generation });
  if (row === undefined) return;
  await executor.insert(documentVersionModel).values({
    ...snapshot,
    documentId: document.id,
    historySequence: 1,
    sourceGeneration: row.generation,
    kind: DocumentVersionKind.BASELINE,
  });
};
export { ensureDocumentBaseline };
