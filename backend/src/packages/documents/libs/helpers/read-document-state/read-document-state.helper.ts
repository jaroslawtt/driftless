import {
  applyDocumentContentRepairs,
  checkYjsDocument,
  COLLABORATION_FRAGMENT_NAME,
  decodeCollaborationState,
  type DocumentContentPayload,
  DocumentValidationRule,
} from "@shared/index";
import * as Y from "yjs";

// What the row stores, unless it is past the limit a room keeps to (it
// would open the document and refuse every change with 4413). A state
// grows once applied: a compact delete set splits the structs it deletes
// from, so the encoded state is measured, not the request.
const toDocumentState = (
  doc: Y.Doc,
  content: DocumentContentPayload,
): DocumentState | null => {
  const state = Y.encodeStateAsUpdate(doc);

  return state.length > DocumentValidationRule.STATE_MAX_BYTES
    ? null
    : { content, state };
};

type DocumentState = {
  // Valid, not yet sanitized.
  content: DocumentContentPayload;
  // What the row stores: the Y.Doc with the repairs applied.
  state: Uint8Array;
};

// The new document's Y.Doc from POST /documents (ADR-0010, decision 6),
// checked as a room checks a change (checkYjsDocument): a state that does
// not decode, waits for missing structs, hides data the JSON does not show
// or holds a node, mark, attribute or link the schema refuses is null, and
// so is one past the room's state limit once applied. A
// structure the check would repair (an empty document) is repaired here
// too, by additions only, and stored so: the editor gets the repair from
// the room when it connects.
const readDocumentState = (encoded: string): DocumentState | null => {
  const doc = new Y.Doc();

  try {
    Y.applyUpdate(doc, decodeCollaborationState(encoded));

    const checked = checkYjsDocument(doc);

    if (checked === null) {
      return null;
    }

    if (checked.repairs.length === 0) {
      return toDocumentState(doc, checked.content);
    }

    let isApplied = false;

    doc.transact(() => {
      isApplied = applyDocumentContentRepairs(
        doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
        checked.repairs,
      );
    });

    // Checked again after the repair: it must leave nothing to repair.
    const repaired = isApplied ? checkYjsDocument(doc) : null;

    return repaired === null || repaired.repairs.length > 0
      ? null
      : toDocumentState(doc, repaired.content);
  } catch {
    // Bytes Yjs cannot read as an update.
    return null;
  } finally {
    doc.destroy();
  }
};

export { readDocumentState };
