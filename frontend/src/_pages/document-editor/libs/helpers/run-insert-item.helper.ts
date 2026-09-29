import { type Editor, type Range } from "@tiptap/react";
import { type DocumentInsertItem } from "../types/types";

// Applies an insert menu's entry at the caret, as one step to undo. From
// the "/" menu the range is the typed "/query": it is deleted first, so the
// block changes without the text that asked for it.
const runInsertItem = (
  editor: Editor,
  item: DocumentInsertItem,
  range?: Range,
): boolean => {
  const chain = editor.chain().focus();

  return item
    .command(range === undefined ? chain : chain.deleteRange(range))
    .run();
};

export { runInsertItem };
