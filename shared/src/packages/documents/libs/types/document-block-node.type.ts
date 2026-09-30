import {
  type CodeBlockLanguage,
  type TextAlignment,
} from "../constants/constants";
import { type DocumentCalloutVariant } from "./document-callout-variant.type";
import { type DocumentInlineNode } from "./document-inline-node.type";

// An alignment other than the default. The default ("left", or null as the
// editor writes it) is stored as no textAlign at all, so a document nobody
// aligned is stored exactly as before alignment existed (ADR-0009).
type DocumentTextAlign = { textAlign?: Exclude<TextAlignment, "left"> };

type DocumentParagraphNode = {
  attrs?: Required<DocumentTextAlign>;
  content?: DocumentInlineNode[];
  type: "paragraph";
};

type DocumentListItemNode = {
  // ProseMirror's "paragraph block*": a list item opens with a paragraph.
  content: [DocumentParagraphNode, ...DocumentBlockNode[]];
  type: "listItem";
};

type DocumentTaskItemNode = {
  attrs: { checked: boolean };
  content: DocumentParagraphNode[];
  type: "taskItem";
};

// A block as it is stored, one variant per block the editor enables
// (getDocumentExtensions in the frontend). An empty paragraph or heading has
// no `content` key, as in ProseMirror's own JSON.
type DocumentBlockNode =
  | DocumentParagraphNode
  | {
      attrs: DocumentTextAlign & { level: 1 | 2 | 3 };
      content?: DocumentInlineNode[];
      type: "heading";
    }
  | {
      attrs: { start: number; type: null | string };
      content: DocumentListItemNode[];
      type: "orderedList";
    }
  | { content: DocumentBlockNode[]; type: "blockquote" }
  | { content: DocumentListItemNode[]; type: "bulletList" }
  | { content: DocumentTaskItemNode[]; type: "taskList" }
  | { type: "horizontalRule" }
  | {
      // The default, "plaintext", is written out, never null (ADR-0009,
      // decision 3).
      attrs: { language: CodeBlockLanguage };
      // The text as typed, line breaks ("\n"), tabs and edge spaces
      // included; no marks. An empty block has no `content` key.
      content?: { text: string; type: "text" }[];
      type: "codeBlock";
    }
  | {
      attrs: { variant: DocumentCalloutVariant };
      // ProseMirror's "paragraph (paragraph | bulletList | orderedList |
      // taskList)*": a callout opens with a paragraph, and the content
      // schema lets only those blocks follow it (no heading, quote, rule or
      // callout).
      content: [DocumentParagraphNode, ...DocumentBlockNode[]];
      type: "callout";
    };

export {
  type DocumentBlockNode,
  type DocumentListItemNode,
  type DocumentParagraphNode,
  type DocumentTaskItemNode,
};
