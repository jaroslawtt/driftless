import { type DocumentCalloutVariant, DocumentNodeType } from "@shared/index";
import { type ResolvedPos } from "@tiptap/pm/model";
import { type ChainedCommands } from "@tiptap/react";

// The depth of the nearest callout around the position, however deep.
const findCalloutDepth = ($position: ResolvedPos): null | number => {
  for (let depth = $position.depth; depth >= 1; depth -= 1) {
    if ($position.node(depth).type.name === DocumentNodeType.CALLOUT) {
      return depth;
    }
  }

  return null;
};

// Adds "make this a callout of that variant" to a command chain (an insert
// menu's entry, ADR-0009 decision 6). Inside a callout it changes the
// callout's variant; elsewhere it wraps the selected blocks in a new
// callout, as Quote wraps them in a quote. Where a callout cannot go — a
// heading (a callout opens with a paragraph), a checklist item (paragraphs
// only) — it applies nowhere, and the menus leave it out.
//
// Kept apart from the Callout extension, with type-only Tiptap imports:
// DOCUMENT_INSERT_ITEMS imports it, and the editor page, a server
// component, imports that constants barrel. @tiptap/react is a "use client"
// module, so on the server every value it exports is a client reference:
// the extension's Node.create failed there when the page loaded.
const setCallout = (
  chain: ChainedCommands,
  variant: DocumentCalloutVariant,
): ChainedCommands => {
  return chain.first(({ commands }) => [
    (): boolean =>
      commands.command(({ state, tr, dispatch }) => {
        const { $from } = state.selection;
        const depth = findCalloutDepth($from);

        if (depth === null) {
          return false;
        }

        if (dispatch !== undefined) {
          tr.setNodeAttribute($from.before(depth), "variant", variant);
        }

        return true;
      }),
    (): boolean => commands.wrapIn(DocumentNodeType.CALLOUT, { variant }),
  ]);
};

export { setCallout };
