import { DocumentNodeType } from "@shared/index";
import { type Editor } from "@tiptap/react";

const ATTACHMENT_NODES: readonly string[] = [
  DocumentNodeType.IMAGE,
  DocumentNodeType.FILE,
];

// Tells the image and file nodes which document the page shows, after the
// editor was made. A new document's page has no id until its first edit
// creates it (ADR-0010, decision 6), and the nodes it inserts from then on
// must be served from that document (ADR-0022, decision 3). The nodes read it
// from their storage, before their option, when they are drawn.
const setAttachmentDocumentId = (
  editor: Editor,
  documentId: null | string,
): void => {
  for (const name of ATTACHMENT_NODES) {
    const storage: unknown = Reflect.get(editor.storage, name);

    if (typeof storage === "object" && storage !== null) {
      Reflect.set(storage, "documentId", documentId);
    }
  }
};

export { setAttachmentDocumentId };
