import { type DocumentBlockNode } from "./document-block-node.type";

// A document's content as the backend stores and returns it: Tiptap JSON
// (ADR-0007, decision 2) after sanitizeDocumentContent.
type DocumentContent = {
  content: DocumentBlockNode[];
  type: "doc";
};

export { type DocumentContent };
