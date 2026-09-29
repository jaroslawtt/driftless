import { type Editor } from "@tiptap/react";
import { DOCUMENT_INSERT_ITEMS } from "../constants/constants";
import { type DocumentInsertItem } from "../types/types";

const WORD_SEPARATOR = /\s+/;

// Whether the query starts one of the item's words — of its label or of its
// keywords — ignoring case: "hea" finds "Heading 2", "h2" finds it by its
// keyword, "ist" finds nothing. Matching word starts, not any substring,
// keeps one or two typed letters from matching half the list.
const matchesQuery = (item: DocumentInsertItem, query: string): boolean => {
  const needle = query.trim().toLowerCase();

  if (needle === "") {
    return true;
  }

  const words = [
    ...item.label.toLowerCase().split(WORD_SEPARATOR),
    ...item.keywords,
  ];

  return words.some((word) => word.startsWith(needle));
};

// Whether the item's command would apply at the caret: editor.can() runs it
// without changing the document. A heading cannot go into a checklist item,
// whose first block must be a paragraph, for example.
const canInsertItem = (editor: Editor, item: DocumentInsertItem): boolean => {
  return item.command(editor.can().chain()).run();
};

// The insert menu's entries for what is typed after "/" (the whole list for
// an empty query), leaving out those that do not apply at the caret.
const getInsertItems = (
  editor: Editor,
  query: string,
): DocumentInsertItem[] => {
  return DOCUMENT_INSERT_ITEMS.filter((item) => {
    return matchesQuery(item, query) && canInsertItem(editor, item);
  });
};

export { canInsertItem, getInsertItems };
