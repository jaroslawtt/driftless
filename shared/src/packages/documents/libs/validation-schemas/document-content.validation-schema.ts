import { z } from "zod";
import {
  CALLOUT_VARIANTS,
  CODE_BLOCK_LANGUAGES,
  HIGHLIGHT_COLORS,
  TEXT_ALIGNMENTS,
} from "../constants/constants";
import {
  DocumentMarkType,
  DocumentNodeType,
  DocumentValidationRule,
} from "../enums/enums";
import { isStorableText } from "../helpers/is-storable-text/is-storable-text.helper";
import { type DocumentCalloutVariant } from "../types/document-callout-variant.type";

// Tiptap JSON as the editor sends it (ADR-0007, decision 4). Only the nodes
// and marks getDocumentExtensions enables in the frontend are accepted, each
// with the attributes Tiptap writes for it and the children ProseMirror's
// schema allows; anything else is a 422. A new editor extension therefore
// needs a matching change here, or saving a document that uses it fails.
//
// This schema only checks. The stored shape comes from
// sanitizeDocumentContent, which normalizes every link href and drops link
// attributes other than href.

const optionalAttribute = z.string().nullable().optional();

const linkMark = z.strictObject({
  type: z.literal(DocumentMarkType.LINK),
  // Tiptap writes all five; target and rel are the editor's fixed values,
  // class and title are never set by it.
  attrs: z.strictObject({
    href: optionalAttribute,
    target: optionalAttribute,
    rel: optionalAttribute,
    class: optionalAttribute,
    title: optionalAttribute,
  }),
});

// Code in a line of text is a mark without attributes, like bold. The
// editor never puts another mark next to it (Tiptap's code mark excludes
// every other one); sanitizeDocumentContent keeps it alone.
const plainMark = z.strictObject({
  type: z.enum([
    DocumentMarkType.BOLD,
    DocumentMarkType.ITALIC,
    DocumentMarkType.STRIKE,
    DocumentMarkType.UNDERLINE,
    DocumentMarkType.CODE,
  ]),
});

// A palette key, never a CSS colour (ADR-0009, decision 4): the editor's
// DocumentHighlight turns any other pasted colour into "yellow".
const highlightMark = z.strictObject({
  type: z.literal(DocumentMarkType.HIGHLIGHT),
  attrs: z.strictObject({ color: z.enum(HIGHLIGHT_COLORS) }),
});

const mark = z.discriminatedUnion("type", [linkMark, plainMark, highlightMark]);

const marks = z.array(mark).optional();

const textNode = z.strictObject({
  type: z.literal(DocumentNodeType.TEXT),
  // ProseMirror refuses an empty text node.
  text: z.string().min(1).refine(isStorableText),
  marks,
});

const hardBreakNode = z.strictObject({
  type: z.literal(DocumentNodeType.HARD_BREAK),
  marks,
});

const inlineNode = z.discriminatedUnion("type", [textNode, hardBreakNode]);

// The text of a code block: ProseMirror's "text*" with no marks, so no
// hardBreak (a line break is "\n" in the text) and no `marks` key at all.
const codeTextNode = z.strictObject({
  type: z.literal(DocumentNodeType.TEXT),
  text: z.string().min(1).refine(isStorableText),
});

// The language comes only from the closed list (ADR-0009, decisions 3 and
// 5); null, or no attrs, is the default, which sanitizeDocumentContent
// writes out as "plaintext".
const codeBlockNode = z.strictObject({
  type: z.literal(DocumentNodeType.CODE_BLOCK),
  attrs: z
    .strictObject({
      language: z.enum(CODE_BLOCK_LANGUAGES).nullable().optional(),
    })
    .optional(),
  content: z.array(codeTextNode).optional(),
});

// TextAlign writes textAlign on every paragraph and heading, null for the
// default; documents saved before it have no attrs on a paragraph at all.
const textAlign = z.enum(TEXT_ALIGNMENTS).nullable().optional();

const paragraphNode = z.strictObject({
  type: z.literal(DocumentNodeType.PARAGRAPH),
  attrs: z.strictObject({ textAlign }).optional(),
  content: z.array(inlineNode).optional(),
});

const headingNode = z.strictObject({
  type: z.literal(DocumentNodeType.HEADING),
  attrs: z.strictObject({ level: z.literal([1, 2, 3]), textAlign }).optional(),
  content: z.array(inlineNode).optional(),
});

// A table cell's attributes (ADR-0009, decisions 3 and 7). colspan and
// rowspan are whole numbers from 1 to TABLE_CELL_SPAN_MAX; a key left out
// is 1. colwidth is null (no column of the cell has a width yet) or one
// width in pixels per column the cell spans. A width is a whole number up
// to TABLE_COLUMN_WIDTH_MAX, or 0 for a column without one:
// prosemirror-tables writes [200, 0] into a cell spanning two columns when
// only the first was resized, and keeps every cell of a column in step, so
// a 0 there is its own "no width" and cannot be dropped. An array of zeros
// only is refused: the library writes null for it.
const tableCellSpan = z
  .int()
  .min(1)
  .max(DocumentValidationRule.TABLE_CELL_SPAN_MAX);

const tableCellAttributes = z
  .strictObject({
    colspan: tableCellSpan.optional(),
    rowspan: tableCellSpan.optional(),
    colwidth: z
      .array(z.int().min(0).max(DocumentValidationRule.TABLE_COLUMN_WIDTH_MAX))
      .nullable()
      .optional(),
  })
  .refine(
    ({ colspan = 1, colwidth }) => {
      return (
        colwidth === null ||
        colwidth === undefined ||
        (colwidth.length === colspan && colwidth.some((width) => width > 0))
      );
    },
    { message: "A cell has one column width per column it spans" },
  );

// Header cells (the header row) and body cells hold paragraphs only
// (ADR-0009, decision 7): no heading, list, code, divider or table, so a
// cell's text is always plain lines.
const tableCellNode = z.strictObject({
  type: z.enum([DocumentNodeType.TABLE_HEADER, DocumentNodeType.TABLE_CELL]),
  attrs: tableCellAttributes.optional(),
  content: z.array(paragraphNode).min(1),
});

// A row may hold no cell at all, as ProseMirror's "(tableCell |
// tableHeader)*" allows: a row whose every column is covered by a rowspan
// from a row above stays as an empty row (prosemirror-tables keeps it after
// deleting the column of its only cell, and a pasted <tr></tr> under a
// rowspan parses to one). Its JSON has no `content` key.
const tableNode = z.strictObject({
  type: z.literal(DocumentNodeType.TABLE),
  content: z
    .array(
      z.strictObject({
        type: z.literal(DocumentNodeType.TABLE_ROW),
        content: z.array(tableCellNode).optional(),
      }),
    )
    .min(1),
});

// Attachment nodes (ADR-0022, decisions 3 and 5). A node holds only the
// attachment's id and hints for drawing it: the document's id is never an
// attribute (the page hands it to the views), and nothing here says whether
// the file still exists, so a node whose attachment was deleted is valid.
const ATTACHMENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const CONTROL_CHARACTER = /\p{Cc}/u;

const attachmentId = z.string().regex(ATTACHMENT_ID_PATTERN);

const imageNode = z.strictObject({
  type: z.literal(DocumentNodeType.IMAGE),
  attrs: z.strictObject({
    attachmentId,
    alt: z
      .string()
      .refine(isStorableText)
      .refine((value) => !CONTROL_CHARACTER.test(value))
      .refine(
        (value) =>
          Array.from(value).length <=
          DocumentValidationRule.ATTACHMENT_ALT_MAX_LENGTH,
        { message: "The alt text is too long" },
      )
      .optional(),
  }),
});

const fileNode = z.strictObject({
  type: z.literal(DocumentNodeType.FILE),
  attrs: z.strictObject({
    attachmentId,
    name: z
      .string()
      .refine(isStorableText)
      .refine((value) => !CONTROL_CHARACTER.test(value))
      .refine(
        (value) =>
          new TextEncoder().encode(value).length <=
          DocumentValidationRule.ATTACHMENT_NAME_MAX_BYTES,
        { message: "The file name is too long" },
      ),
    size: z.int().min(0).max(DocumentValidationRule.ATTACHMENT_SIZE_MAX),
  }),
});

type ParagraphNodePayload = z.infer<typeof paragraphNode>;

type ListItemNodePayload = {
  content: [ParagraphNodePayload, ...BlockNodePayload[]];
  type: "listItem";
};

type TaskItemNodePayload = {
  attrs?: { checked?: boolean | undefined } | undefined;
  content: ParagraphNodePayload[];
  type: "taskItem";
};

type BlockNodePayload =
  | ParagraphNodePayload
  | z.infer<typeof headingNode>
  | {
      attrs?:
        | {
            start?: null | number | undefined;
            type?: "1" | "a" | "A" | "i" | "I" | null | undefined;
          }
        | undefined;
      content: ListItemNodePayload[];
      type: "orderedList";
    }
  | { content: BlockNodePayload[]; type: "blockquote" }
  | { content: ListItemNodePayload[]; type: "bulletList" }
  | { content: TaskItemNodePayload[]; type: "taskList" }
  | { type: "horizontalRule" }
  | z.infer<typeof codeBlockNode>
  | z.infer<typeof tableNode>
  | z.infer<typeof imageNode>
  | z.infer<typeof fileNode>
  | {
      attrs?: { variant?: DocumentCalloutVariant | undefined } | undefined;
      content: [ParagraphNodePayload, ...BlockNodePayload[]];
      type: "callout";
    };

// The blocks a callout holds after its first paragraph: ProseMirror's
// "paragraph (paragraph | bulletList | orderedList | taskList)*" (ADR-0009,
// decision 3). No heading, quote, rule or callout directly; a list item
// inside may still hold any block, as elsewhere.
const CALLOUT_CHILD_TYPES: ReadonlySet<string> = new Set([
  DocumentNodeType.PARAGRAPH,
  DocumentNodeType.BULLET_LIST,
  DocumentNodeType.ORDERED_LIST,
  DocumentNodeType.TASK_LIST,
]);

// The nodes that hold other blocks refer back to this one. z.lazy builds the
// union once, on first use, after every const above exists.
const blockNode: z.ZodType<BlockNodePayload> = z.lazy(() => {
  const listItemNode = z.strictObject({
    type: z.literal(DocumentNodeType.LIST_ITEM),
    content: z.tuple([paragraphNode], blockNode),
  });

  const taskItemNode = z.strictObject({
    type: z.literal(DocumentNodeType.TASK_ITEM),
    attrs: z.strictObject({ checked: z.boolean().optional() }).optional(),
    content: z.array(paragraphNode).min(1),
  });

  return z.discriminatedUnion("type", [
    paragraphNode,
    headingNode,
    z.strictObject({
      type: z.literal(DocumentNodeType.BLOCKQUOTE),
      content: z.array(blockNode).min(1),
    }),
    z.strictObject({
      type: z.literal(DocumentNodeType.BULLET_LIST),
      content: z.array(listItemNode).min(1),
    }),
    z.strictObject({
      type: z.literal(DocumentNodeType.ORDERED_LIST),
      attrs: z
        .strictObject({
          // Tiptap writes null for an <ol start> it cannot parse (NaN).
          start: z.int().nullable().optional(),
          // The list style Tiptap reads from an <ol type="…"> attribute.
          type: z.enum(["1", "a", "A", "i", "I"]).nullable().optional(),
        })
        .optional(),
      content: z.array(listItemNode).min(1),
    }),
    z.strictObject({
      type: z.literal(DocumentNodeType.TASK_LIST),
      content: z.array(taskItemNode).min(1),
    }),
    z.strictObject({ type: z.literal(DocumentNodeType.HORIZONTAL_RULE) }),
    codeBlockNode,
    tableNode,
    imageNode,
    fileNode,
    z.strictObject({
      type: z.literal(DocumentNodeType.CALLOUT),
      attrs: z
        .strictObject({ variant: z.enum(CALLOUT_VARIANTS).optional() })
        .optional(),
      content: z.tuple(
        [paragraphNode],
        blockNode.refine((node) => CALLOUT_CHILD_TYPES.has(node.type), {
          message: "A callout holds only paragraphs and lists",
        }),
      ),
    }),
  ]);
});

const docNode = z.strictObject({
  type: z.literal(DocumentNodeType.DOC),
  content: z.array(blockNode).min(1),
});

// Deepest nesting of objects and arrays, walked with an explicit stack: a
// recursive walk (or Zod's own recursive parse) of a hostile payload nested
// thousands deep would overflow the call stack before any limit applied.
const exceedsDepth = (value: unknown, maxDepth: number): boolean => {
  const stack: { depth: number; value: unknown }[] = [{ depth: 1, value }];

  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    if (typeof entry.value !== "object" || entry.value === null) {
      continue;
    }

    if (entry.depth > maxDepth) {
      return true;
    }

    for (const child of Object.values(entry.value)) {
      stack.push({ depth: entry.depth + 1, value: child });
    }
  }

  return false;
};

const getSerializedSize = (value: unknown): null | number => {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return null;
  }
};

// Depth and size are checked on the raw value first; the pipe runs the
// structural schema only when both pass.
const documentContent = z
  .unknown()
  .superRefine((value, context) => {
    if (exceedsDepth(value, DocumentValidationRule.CONTENT_MAX_DEPTH)) {
      context.addIssue({
        code: "custom",
        message: "Content is nested too deeply",
        abort: true,
      });

      return;
    }

    const size = getSerializedSize(value);

    if (size === null || size > DocumentValidationRule.CONTENT_MAX_BYTES) {
      context.addIssue({
        code: "custom",
        message: "Content is too large",
        abort: true,
      });
    }
  })
  .pipe(docNode);

// The recursive payload types are exported only because shared emits
// declarations, which must be able to name them.
export { documentContent };
export {
  type BlockNodePayload,
  type ListItemNodePayload,
  type TaskItemNodePayload,
};
