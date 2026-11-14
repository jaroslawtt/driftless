import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  encodeCollaborationState,
  sanitizeDocumentContent,
} from "@shared/index";
import * as Y from "yjs";
// Not the documents barrel: it loads the repository, which imports this
// package's barrel (a cycle at module load).
import { readDocumentState } from "~/packages/documents/libs/helpers/read-document-state/read-document-state.helper";

// The new generation's Y.Doc, built from a version's validated JSON
// (ADR-0017, decision 1): fresh structs, no history of the old ones, a
// client id of its own. It goes through the same check as a new document's
// state (readDocumentState), so nothing reaches the row through a bypass of
// the validators. null: the content cannot be stored as a room state.
const buildRestoredState = (
  content: DocumentContent,
): { content: DocumentContent; state: Uint8Array } | null => {
  const doc = new Y.Doc();

  try {
    documentContentToYXmlFragment(
      content,
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );

    const read = readDocumentState(
      encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
    );

    return read === null
      ? null
      : { content: sanitizeDocumentContent(read.content), state: read.state };
  } finally {
    doc.destroy();
  }
};

export { buildRestoredState };
