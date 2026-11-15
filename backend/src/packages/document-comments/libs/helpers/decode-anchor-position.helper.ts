import { COLLABORATION_FRAGMENT_NAME } from "@shared/index";
import * as Y from "yjs";
import { DocumentCommentError } from "../exceptions/exceptions";

// A relative position the client made with Y.encodeRelativePosition: it
// decodes, encodes back to the same bytes and points into the document's
// fragment or one of its elements. Only the client resolves it (ADR-0019,
// "API"); here it is only checked.
const decodeAnchorPosition = (encoded: string): Uint8Array => {
  const bytes = new Uint8Array(Buffer.from(encoded, "base64"));

  try {
    const position = Y.decodeRelativePosition(bytes);
    const isRoot = position.tname === COLLABORATION_FRAGMENT_NAME;
    const isElement = position.type !== null || position.item !== null;
    const isOtherRoot =
      position.tname !== null && position.tname !== COLLABORATION_FRAGMENT_NAME;
    const canonical =
      Buffer.compare(Y.encodeRelativePosition(position), bytes) === 0;

    if ((!isRoot && !isElement) || isOtherRoot || !canonical) {
      throw new DocumentCommentError("invalid-anchor");
    }
  } catch (error: unknown) {
    if (error instanceof DocumentCommentError) throw error;

    throw new DocumentCommentError("invalid-anchor");
  }

  return bytes;
};

export { decodeAnchorPosition };
