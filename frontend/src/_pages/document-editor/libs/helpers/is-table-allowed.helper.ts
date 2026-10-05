import { DocumentNodeType } from "@shared/index";
import { type ResolvedPos } from "@tiptap/pm/model";

// The blocks a table is never put into. A table cell holds paragraphs only
// (ADR-0009, decision 7), and a callout and a checklist item hold no table
// either (the content schema): insertTable would put it a level up,
// splitting the block, or next to the table the caret is in.
const BLOCKS_WITHOUT_TABLE: ReadonlySet<string> = new Set([
  DocumentNodeType.CALLOUT,
  DocumentNodeType.TASK_ITEM,
  DocumentNodeType.TABLE,
]);

// Whether a table may go in at the position: not inside a table, a callout
// or a checklist item, however deep. Type-only Tiptap imports, as in
// isDividerAllowed: DOCUMENT_INSERT_ITEMS uses it.
const isTableAllowed = ($position: ResolvedPos): boolean => {
  for (let depth = $position.depth; depth >= 1; depth -= 1) {
    if (BLOCKS_WITHOUT_TABLE.has($position.node(depth).type.name)) {
      return false;
    }
  }

  return true;
};

export { isTableAllowed };
