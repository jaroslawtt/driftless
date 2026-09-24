import { type Node } from "@tiptap/pm/model";

// Whether nothing has been written yet: every top-level block is an empty
// line of text (a new document's title and paragraph). An empty list or
// checklist is already something the writer made, so it does not count.
const isDocumentBlank = (document: Node): boolean => {
  let isBlank = true;

  document.forEach((block) => {
    if (!block.isTextblock || block.childCount > 0) {
      isBlank = false;
    }
  });

  return isBlank;
};

export { isDocumentBlank };
