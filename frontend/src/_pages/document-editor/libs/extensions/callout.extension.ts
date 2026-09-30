import {
  CALLOUT_VARIANTS,
  type DocumentCalloutVariant,
  DocumentNodeType,
} from "@shared/index";
import {
  DOMParser,
  Fragment,
  type Node as ProseMirrorNode,
  type ResolvedPos,
  type Schema,
} from "@tiptap/pm/model";
import { type Editor, mergeAttributes, Node } from "@tiptap/react";

const CALLOUT_NODE_NAME = DocumentNodeType.CALLOUT;

const [DEFAULT_VARIANT] = CALLOUT_VARIANTS;

// The name a screen reader gives each variant's note: role="note" alone
// reads both the same, and the colour that tells them apart is not heard.
const CALLOUT_LABELS = {
  info: "Info",
  warning: "Warning",
} as const satisfies Record<DocumentCalloutVariant, string>;

const isCalloutVariant = (value: unknown): value is DocumentCalloutVariant => {
  return CALLOUT_VARIANTS.some((variant) => variant === value);
};

// The blocks of a pasted or loaded <aside data-type="callout">, made to fit
// the callout: a nested callout gives up its frame and keeps its blocks (a
// callout holds no callout, and ProseMirror would close the outer one and
// leave it empty), and a callout that opens with anything but a paragraph
// gets an empty one first (ProseMirror would otherwise drop the callout
// and keep only the list).
const getCalloutContent = (
  element: globalThis.Node,
  schema: Schema,
): Fragment => {
  const blocks: ProseMirrorNode[] = [];
  const flatten = (node: ProseMirrorNode): void => {
    if (node.type.name === CALLOUT_NODE_NAME) {
      node.forEach(flatten);
    } else {
      blocks.push(node);
    }
  };

  DOMParser.fromSchema(schema).parseSlice(element).content.forEach(flatten);

  const paragraph = schema.nodes["paragraph"];

  if (paragraph !== undefined && blocks[0]?.type !== paragraph) {
    blocks.unshift(paragraph.create());
  }

  return Fragment.from(blocks);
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
        ): { "aria-label": string; "data-variant": DocumentCalloutVariant } => {
          const value = attributes["variant"];
          const variant = isCalloutVariant(value) ? value : DEFAULT_VARIANT;

          return {
            "data-variant": variant,
            "aria-label": CALLOUT_LABELS[variant],
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: `aside[data-type="${CALLOUT_NODE_NAME}"]`,
        getContent: getCalloutContent,
      },
    ];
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
