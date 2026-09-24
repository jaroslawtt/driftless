import { type DocumentInlineNode } from "./document-inline-node.type";

type DocumentParagraphNode = {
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
      attrs: { level: 1 | 2 | 3 };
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
  | { content: DocumentTaskItemNode[]; type: "taskList" };

export {
  type DocumentBlockNode,
  type DocumentListItemNode,
  type DocumentParagraphNode,
  type DocumentTaskItemNode,
};
