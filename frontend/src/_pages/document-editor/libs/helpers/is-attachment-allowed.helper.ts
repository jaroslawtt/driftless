import { DocumentNodeType } from "@shared/index";
import { type Node, type ResolvedPos } from "@tiptap/pm/model";
import { isInDocumentTitle } from "./is-in-document-title.helper";

// Blocks an image or a file is never inserted from the menus: a callout and a
// checklist item hold paragraphs and lists, a table cell paragraphs, a code
// block text only (ADR-0022, decision 9).
const BLOCKS_WITHOUT_ATTACHMENT: ReadonlySet<string> = new Set([
  DocumentNodeType.CALLOUT,
  DocumentNodeType.CODE_BLOCK,
  DocumentNodeType.TABLE,
  DocumentNodeType.TASK_ITEM,
]);

// Whether the "Image" and "File" entries apply at the position: not in the
// document's title and not inside a callout, a checklist item, a table or a
// code block, however deep. Type-only Tiptap imports, like isDividerAllowed:
// DOCUMENT_INSERT_ITEMS uses it.
const isAttachmentAllowed = (
  document: Node,
  $position: ResolvedPos,
): boolean => {
  if (isInDocumentTitle(document, $position.pos)) {
    return false;
  }

  for (let depth = $position.depth; depth >= 1; depth -= 1) {
    if (BLOCKS_WITHOUT_ATTACHMENT.has($position.node(depth).type.name)) {
      return false;
    }
  }

  return true;
};

export { isAttachmentAllowed };
