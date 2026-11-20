import {
  type DiffNode,
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentInlineNode,
  type DocumentListItemNode,
  type DocumentTableCellNode,
  type DocumentTableRowNode,
  type DocumentTaskItemNode,
} from "../../types/types";

type DiffableNode =
  | DiffNode
  | DocumentBlockNode
  | DocumentContent
  | DocumentInlineNode
  | DocumentListItemNode
  | DocumentTableCellNode
  | DocumentTableRowNode
  | DocumentTaskItemNode;

// How a node takes part in a comparison. `key` decides which nodes of a
// window of changed blocks may be paired: the node's type, and for an image
// or a file its attachment too (another file is a deletion and an insertion).
type NodeShape =
  | { kind: "text"; key: string; inline: DocumentInlineNode[] }
  | { kind: "children"; key: string; children: DiffNode[] }
  | { kind: "lines"; key: string; text: string }
  | { kind: "atom"; key: string }
  // doc, text and hardBreak: never a block of a diff.
  | { kind: "leaf"; key: string };

// Exhaustive over every DocumentNodeType (ADR-0027, decision 3): a node type
// added without a branch is a compile error.
const getNodeShape = (node: DiffableNode): NodeShape => {
  switch (node.type) {
    case "doc":
    case "text":
    case "hardBreak": {
      return { kind: "leaf", key: node.type };
    }

    case "paragraph":
    case "heading": {
      return { kind: "text", key: node.type, inline: node.content ?? [] };
    }

    case "blockquote":
    case "callout":
    case "bulletList":
    case "orderedList":
    case "taskList":
    case "listItem":
    case "taskItem":
    case "table":
    case "tableCell":
    case "tableHeader": {
      return { kind: "children", key: node.type, children: node.content };
    }

    case "tableRow": {
      return {
        kind: "children",
        key: node.type,
        children: node.content ?? [],
      };
    }

    case "codeBlock": {
      return {
        kind: "lines",
        key: node.type,
        text: (node.content ?? []).map((part) => part.text).join(""),
      };
    }

    case "horizontalRule": {
      return { kind: "atom", key: node.type };
    }

    case "image":
    case "file": {
      return {
        kind: "atom",
        key: `${node.type}:${node.attrs.attachmentId}`,
      };
    }

    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};

export { type DiffableNode, getNodeShape, type NodeShape };
