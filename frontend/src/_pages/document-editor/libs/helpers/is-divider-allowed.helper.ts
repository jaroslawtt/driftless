import { DocumentNodeType } from "@shared/index";
import { type ResolvedPos } from "@tiptap/pm/model";

// The blocks a divider is never put into, even where ProseMirror would fit
// one a level up: in a callout or a checklist item it would split the block
// in two and leave empty lines behind (ticket rich-text/02, «Решения»); in
// a table it would split the table, whose cells hold paragraphs only
// (ticket rich-text/05).
const BLOCKS_WITHOUT_DIVIDER: ReadonlySet<string> = new Set([
  DocumentNodeType.CALLOUT,
  DocumentNodeType.TASK_ITEM,
  DocumentNodeType.TABLE,
]);

// Whether a divider may go in at the position: not inside a callout, a
// checklist item or a table, however deep. The "Divider" menu entry and the "---"
// input rules ask here. Type-only Tiptap imports: DOCUMENT_INSERT_ITEMS
// uses it, and the editor page, a server component, imports that barrel
// (see setCallout).
const isDividerAllowed = ($position: ResolvedPos): boolean => {
  for (let depth = $position.depth; depth >= 1; depth -= 1) {
    if (BLOCKS_WITHOUT_DIVIDER.has($position.node(depth).type.name)) {
      return false;
    }
  }

  return true;
};

export { isDividerAllowed };
