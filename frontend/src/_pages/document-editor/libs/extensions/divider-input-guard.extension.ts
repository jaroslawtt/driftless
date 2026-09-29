import { Extension, InputRule } from "@tiptap/react";
import { isDividerAllowed } from "../helpers/is-divider-allowed.helper";

// The input rules of StarterKit's divider (@tiptap/extension-horizontal-
// rule), repeated here: "---", "—-", "___ " and "*** " alone on a line.
const DIVIDER_INPUT_PATTERN = /^(?:---|—-|___\s|\*\*\*\s)$/;

// "---" and the other divider input rules, typed in a callout or a
// checklist item, stay text: a divider there would split the block and
// leave an empty one behind (isDividerAllowed; the "Divider" menu entry is
// hidden there too). Tiptap tries input rules in extension priority order
// and stops at the first that changes the document, so this rule, above
// the divider's priority, types the character itself there and nothing
// else is tried; elsewhere it passes (null) and the divider's rule runs.
// Not undoable, so Backspace right after it deletes the character as
// usual instead of "undoing" it into the same text. An extension, not part
// of the Callout node: a node's priority would also move it in the schema.
const DividerInputGuard = Extension.create({
  name: "dividerInputGuard",
  priority: 101,

  addInputRules() {
    return [
      new InputRule({
        find: DIVIDER_INPUT_PATTERN,
        undoable: false,
        handler: ({ state, range, match }): null | undefined => {
          const { from, to, $from } = state.selection;

          if (isDividerAllowed($from)) {
            return null;
          }

          state.tr.insertText(match[0].slice(from - range.from), from, to);

          return undefined;
        },
      }),
    ];
  },
});

export { DividerInputGuard };
