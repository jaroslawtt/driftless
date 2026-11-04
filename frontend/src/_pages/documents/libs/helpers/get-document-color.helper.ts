import { DOCUMENT_COLORS, type DocumentColor } from "../constants/constants";

// FNV-1a, 32 bits, as the presence colour is (getPresenceColor in shared):
// a document has the same colour on every render and for every reader,
// stored nowhere. By the id, not the title (ADR-0015, decision 4): a rename
// does not recolour the document, and the documents named "Untitled" do not
// all share one colour. Two documents may share a colour; the letter and the
// title tell them apart.
const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

const getDocumentColor = (documentId: string): DocumentColor => {
  let hash = FNV_OFFSET;

  for (let index = 0; index < documentId.length; index += 1) {
    hash ^= documentId.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }

  return DOCUMENT_COLORS[hash % DOCUMENT_COLORS.length] ?? "blue";
};

export { getDocumentColor };
