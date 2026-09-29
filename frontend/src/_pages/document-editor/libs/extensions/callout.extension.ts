import {
  CALLOUT_VARIANTS,
  type DocumentCalloutVariant,
  DocumentNodeType,
} from "@shared/index";
import { type ResolvedPos } from "@tiptap/pm/model";
import { type Editor, mergeAttributes, Node } from "@tiptap/react";

const CALLOUT_NODE_NAME = DocumentNodeType.CALLOUT;

const [DEFAULT_VARIANT] = CALLOUT_VARIANTS;

const isCalloutVariant = (value: unknown): value is DocumentCalloutVariant => {
  return CALLOUT_VARIANTS.some((variant) => variant === value);
};

// The depth of the callout the position sits in directly (its parent's
// parent), or null. A line in a list inside a callout is not "directly".
const getParentCalloutDepth = ($position: ResolvedPos): null | number => {
  const depth = $position.depth - 1;

  return depth >= 1 && $position.node(depth).type.name === CALLOUT_NODE_NAME
    ? depth
    : null;
};

// The empty paragraph right inside a callout that holds the caret, with its
// place among the callout's blocks; null anywhere else.
const getEmptyCalloutLine = (
  editor: Editor,
): { index: number; count: number } | null => {
  const { selection } = editor.state;
  const { $from } = selection;
  const depth = getParentCalloutDepth($from);

  if (
    !selection.empty ||
    depth === null ||
    $from.parent.type.name !== "paragraph" ||
    $from.parent.content.size > 0
  ) {
    return null;
  }

  return { index: $from.index(depth), count: $from.node(depth).childCount };
};

// A note set off from the text by a frame and a fill (ADR-0009, decisions 1
// and 3): `variant` is info or warning, the blocks inside are paragraphs
// and lists — what documentContentValidationSchema accepts, so a save never
// meets a 422. A pasted <aside data-type="callout"> keeps its variant only
// if it is one of CALLOUT_VARIANTS; any other value, or none, is info.
//
// Keys, while the caret is on an empty line right inside a callout. Enter
// on an empty line above the last only adds a line: ProseMirror's own
// Enter (liftEmptyBlock) would split the callout in two. The rest is
// ProseMirror's and is covered by tests: Enter on the empty last line
// moves it out under the callout (a callout with only that line is gone),
// and Backspace at the start of the only, empty line removes the callout
// and keeps the line (joinBackward lifts it).
const Callout = Node.create({
  name: CALLOUT_NODE_NAME,
  group: "block",
  content: "paragraph (paragraph | bulletList | orderedList | taskList)*",
  defining: true,

  addAttributes() {
    return {
      variant: {
        default: DEFAULT_VARIANT,
        parseHTML: (element: HTMLElement): DocumentCalloutVariant => {
          const variant = element.getAttribute("data-variant");

          return isCalloutVariant(variant) ? variant : DEFAULT_VARIANT;
        },
        renderHTML: (
          attributes: Record<string, unknown>,
        ): { "data-variant": DocumentCalloutVariant } => {
          const variant = attributes["variant"];

          return {
            "data-variant": isCalloutVariant(variant)
              ? variant
              : DEFAULT_VARIANT,
          };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: `aside[data-type="${CALLOUT_NODE_NAME}"]` }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "aside",
      mergeAttributes(
        { "data-type": CALLOUT_NODE_NAME, role: "note" },
        HTMLAttributes,
      ),
      0,
    ];
  },

  addKeyboardShortcuts() {
    return {
      // The last empty line is left to ProseMirror's liftEmptyBlock (the
      // editor's own Enter), which already moves it out.
      Enter: ({ editor }): boolean => {
        const line = getEmptyCalloutLine(editor);

        return line !== null && line.index < line.count - 1
          ? editor.commands.splitBlock()
          : false;
      },
    };
  },
});

export { Callout };
