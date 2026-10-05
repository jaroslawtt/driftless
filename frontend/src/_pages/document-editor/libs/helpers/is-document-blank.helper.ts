import { DocumentNodeType } from "@shared/index";
import { type Node } from "@tiptap/pm/model";

// The lines a new document starts with: its title and the paragraph under
// it (or what they are turned into by the block-type menu).
const WRITABLE_LINE_TYPES: ReadonlySet<string> = new Set([
  DocumentNodeType.PARAGRAPH,
  DocumentNodeType.HEADING,
]);

// Whether nothing has been written yet: every top-level block is an empty
// paragraph or heading (a new document's title and paragraph). An empty
// list, checklist, code block or table is already something the writer made, so
// it does not count, although a code block is a line of text too.
const isDocumentBlank = (document: Node): boolean => {
  let isBlank = true;

  document.forEach((block) => {
    if (!WRITABLE_LINE_TYPES.has(block.type.name) || block.childCount > 0) {
      isBlank = false;
    }
  });

  return isBlank;
};

export { isDocumentBlank };
