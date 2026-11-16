import {
  CALLOUT_VARIANTS,
  CODE_BLOCK_LANGUAGES,
  type TextAlignment,
} from "../../constants/constants";
import { DocumentValidationRule } from "../../enums/enums";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentContentPayload,
  type DocumentInlineNode,
  type DocumentListItemNode,
  type DocumentMark,
  type DocumentParagraphNode,
} from "../../types/types";
import { getLinkHref } from "../get-link-href/get-link-href.helper";

type BlockPayload = DocumentContentPayload["content"][number];

type ParagraphPayload = Extract<BlockPayload, { type: "paragraph" }>;

type InlinePayload = NonNullable<ParagraphPayload["content"]>[number];

type MarkPayload = NonNullable<InlinePayload["marks"]>[number];

type ListItemPayload = Extract<
  BlockPayload,
  { type: "bulletList" }
>["content"][number];

// A link whose href getLinkHref refuses (javascript:, data:, a scheme
// hidden behind a tab…) loses the mark and keeps its text. An accepted href
// is stored as getLinkHref returns it, the parsed URL, and every other link
// attribute (target, rel, class, title) is dropped: the editor sets target
// and rel itself.
const sanitizeMark = (mark: MarkPayload): DocumentMark | null => {
  if (mark.type === "highlight") {
    return { type: "highlight", attrs: { color: mark.attrs.color } };
  }

  if (mark.type !== "link") {
    return { type: mark.type };
  }

  const href = getLinkHref(mark.attrs.href ?? "");

  return href === null ? null : { type: "link", attrs: { href } };
};

const CODE_MARK = { type: "code" } as const satisfies DocumentMark;

// `marks` is left out when none is left, as ProseMirror writes it. A text
// holds at most one mark of each type (two links on one text are invalid in
// ProseMirror): the first one that survives sanitizeMark is kept. Code in
// a line of text stands alone: Tiptap's code mark excludes every other
// mark, so ProseMirror would refuse to open a text that has both.
const sanitizeMarks = (
  marks: MarkPayload[] | undefined,
): { marks?: DocumentMark[] } => {
  const kept = (marks ?? [])
    .map(sanitizeMark)
    .filter((mark) => mark !== null)
    .filter(
      (mark, index, all) =>
        all.findIndex((other) => other.type === mark.type) === index,
    );

  if (kept.some((mark) => mark.type === CODE_MARK.type)) {
    return { marks: [CODE_MARK] };
  }

  return kept.length > 0 ? { marks: kept } : {};
};

const sanitizeInline = (node: InlinePayload): DocumentInlineNode => {
  return node.type === "text"
    ? { type: "text", text: node.text, ...sanitizeMarks(node.marks) }
    : { type: "hardBreak", ...sanitizeMarks(node.marks) };
};

const sanitizeInlineContent = (
  content: InlinePayload[] | undefined,
): { content?: DocumentInlineNode[] } => {
  return content !== undefined && content.length > 0
    ? { content: content.map(sanitizeInline) }
    : {};
};

// Center and right are kept; the default ("left", or null as the editor
// writes it on every paragraph and heading) is left out, so a document
// nobody aligned is stored exactly as it was before alignment existed.
const sanitizeTextAlign = (
  attrs: { textAlign?: null | TextAlignment | undefined } | undefined,
): { textAlign?: Exclude<TextAlignment, "left"> } => {
  const value = attrs?.textAlign;

  return value === "center" || value === "right" ? { textAlign: value } : {};
};

// Every paragraph goes through here, those in list items, checklist items
// and quotes too, so none of them loses its alignment.
const sanitizeParagraph = (node: ParagraphPayload): DocumentParagraphNode => {
  const { textAlign } = sanitizeTextAlign(node.attrs);

  return {
    type: "paragraph",
    ...(textAlign === undefined ? {} : { attrs: { textAlign } }),
    ...sanitizeInlineContent(node.content),
  };
};

const limitBytes = (value: string, maxBytes: number): string => {
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;

  for (const point of value) {
    bytes += encoder.encode(point).length;

    if (bytes > maxBytes) {
      break;
    }

    result += point;
  }

  return result;
};

// The hints of attachment nodes are stored in NFC and cut to their limits,
// so the stored value passes the content schema again (idempotent).
const sanitizeAlt = (alt: string | undefined): string => {
  return Array.from(alt?.normalize("NFC") ?? "")
    .slice(0, DocumentValidationRule.ATTACHMENT_ALT_MAX_LENGTH)
    .join("");
};

const sanitizeAttachmentName = (name: string): string => {
  return limitBytes(
    name.normalize("NFC"),
    DocumentValidationRule.ATTACHMENT_NAME_MAX_BYTES,
  );
};

const sanitizeListItem = (node: ListItemPayload): DocumentListItemNode => {
  const [paragraph, ...blocks] = node.content;

  return {
    type: "listItem",
    // sanitizeBlock is declared below: blocks and list items hold each other.
    content: [sanitizeParagraph(paragraph), ...blocks.map(sanitizeBlock)],
  };
};

const sanitizeBlock = (node: BlockPayload): DocumentBlockNode => {
  switch (node.type) {
    case "paragraph": {
      return sanitizeParagraph(node);
    }

    case "heading": {
      return {
        type: "heading",
        attrs: {
          level: node.attrs?.level ?? 1,
          ...sanitizeTextAlign(node.attrs),
        },
        ...sanitizeInlineContent(node.content),
      };
    }

    case "blockquote": {
      return { type: "blockquote", content: node.content.map(sanitizeBlock) };
    }

    case "bulletList": {
      return {
        type: "bulletList",
        content: node.content.map(sanitizeListItem),
      };
    }

    case "orderedList": {
      return {
        type: "orderedList",
        attrs: {
          // A missing, unparsed (null) or non-positive start counts from 1.
          start: Math.max(node.attrs?.start ?? 1, 1),
          type: node.attrs?.type ?? null,
        },
        content: node.content.map(sanitizeListItem),
      };
    }

    case "taskList": {
      return {
        type: "taskList",
        content: node.content.map((item) => ({
          type: "taskItem",
          attrs: { checked: item.attrs?.checked ?? false },
          content: item.content.map(sanitizeParagraph),
        })),
      };
    }

    case "horizontalRule": {
      return { type: "horizontalRule" };
    }

    // Not a paragraph: the text is kept exactly as typed (no trimming of
    // spaces or line breaks), and the default language is written out.
    case "codeBlock": {
      const content = node.content ?? [];

      return {
        type: "codeBlock",
        attrs: { language: node.attrs?.language ?? CODE_BLOCK_LANGUAGES[0] },
        ...(content.length > 0
          ? {
              content: content.map((child) => ({
                type: "text",
                text: child.text,
              })),
            }
          : {}),
      };
    }

    // Each cell's attributes are written out, the defaults included
    // (colspan 1, rowspan 1, colwidth null, as the editor writes them), and
    // its paragraphs go through sanitizeParagraph like any other.
    case "table": {
      return {
        type: "table",
        // A row without cells (all its columns covered by a rowspan from
        // above) is stored without `content`, as ProseMirror writes it.
        content: node.content.map((row) => {
          const cells = row.content ?? [];

          return {
            type: "tableRow",
            ...(cells.length > 0
              ? {
                  content: cells.map((cell) => ({
                    type: cell.type,
                    attrs: {
                      colspan: cell.attrs?.colspan ?? 1,
                      rowspan: cell.attrs?.rowspan ?? 1,
                      colwidth: cell.attrs?.colwidth ?? null,
                    },
                    content: cell.content.map(sanitizeParagraph),
                  })),
                }
              : {}),
          };
        }),
      };
    }

    case "image": {
      return {
        type: "image",
        attrs: {
          attachmentId: node.attrs.attachmentId,
          alt: sanitizeAlt(node.attrs.alt),
        },
      };
    }

    case "file": {
      return {
        type: "file",
        attrs: {
          attachmentId: node.attrs.attachmentId,
          name: sanitizeAttachmentName(node.attrs.name),
          size: node.attrs.size,
        },
      };
    }

    case "callout": {
      const [paragraph, ...blocks] = node.content;

      return {
        type: "callout",
        // A callout with no variant is the first one, info.
        attrs: { variant: node.attrs?.variant ?? CALLOUT_VARIANTS[0] },
        content: [sanitizeParagraph(paragraph), ...blocks.map(sanitizeBlock)],
      };
    }

    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};

// The content to store, built afresh from content documentContent accepted
// (ADR-0007, decision 4): links are rechecked and stripped as sanitizeMark
// says, attributes Tiptap leaves at their defaults are written out (the
// default alignment excepted, see sanitizeTextAlign), and nothing outside
// the known shape can pass through. A pure function: the
// backend runs it before every write.
const sanitizeDocumentContent = (
  content: DocumentContentPayload,
): DocumentContent => {
  return { type: "doc", content: content.content.map(sanitizeBlock) };
};

export { sanitizeDocumentContent };
