import { DocumentNodeType } from "../../../../documents/documents";
import { type DocumentContentRepair } from "../../types/types";

type JsonObject = Record<string, unknown>;

// Containers that a merge of two valid edits can leave without a child: A
// deletes the first item of a two-item list, B the second, and the merged
// list has none. The content schema refuses them; the rules below give
// each the smallest valid shape (ADR-0010, «Уточнение 2026-10-06»).

// Removed when empty: the block means nothing without children.
const DELETE_WHEN_EMPTY: ReadonlySet<string> = new Set([
  DocumentNodeType.BLOCKQUOTE,
  DocumentNodeType.BULLET_LIST,
  DocumentNodeType.ORDERED_LIST,
  DocumentNodeType.TASK_LIST,
  DocumentNodeType.TABLE,
]);

// Given an empty paragraph when empty: the document itself, items and
// cells (removing a cell would break the table's shape), callouts.
const PARAGRAPH_WHEN_EMPTY: ReadonlySet<string> = new Set([
  DocumentNodeType.DOC,
  DocumentNodeType.LIST_ITEM,
  DocumentNodeType.TASK_ITEM,
  DocumentNodeType.TABLE_CELL,
  DocumentNodeType.TABLE_HEADER,
  DocumentNodeType.CALLOUT,
]);

// "paragraph block*": two inserts at the start, made at once, may put
// another block first.
const STARTS_WITH_PARAGRAPH: ReadonlySet<string> = new Set([
  DocumentNodeType.LIST_ITEM,
  DocumentNodeType.CALLOUT,
]);

const TABLE_CELLS: ReadonlySet<string> = new Set([
  DocumentNodeType.TABLE_CELL,
  DocumentNodeType.TABLE_HEADER,
]);

// Every node the walk descends into: the containers above and table rows,
// which may be empty themselves but hold cells.
const CONTAINERS: ReadonlySet<string> = new Set([
  ...DELETE_WHEN_EMPTY,
  ...PARAGRAPH_WHEN_EMPTY,
  DocumentNodeType.TABLE_ROW,
]);

const isJsonObject = (value: unknown): value is JsonObject => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const isParagraph = (value: unknown): boolean => {
  return isJsonObject(value) && value["type"] === DocumentNodeType.PARAGRAPH;
};

// colspan and colwidth are two attributes of one cell, each written last
// one wins: A merging two cells (colspan 2, colwidth [120, 0]) and B
// resizing the first column (colwidth [90]) at once leave a colwidth whose
// length is not the colspan. The width is dropped; the editor draws the
// column at its default width.
const hasMismatchedColumnWidth = (attrs: unknown): boolean => {
  if (!isJsonObject(attrs) || !Array.isArray(attrs["colwidth"])) {
    return false;
  }

  const colspan = typeof attrs["colspan"] === "number" ? attrs["colspan"] : 1;

  return attrs["colwidth"].length !== colspan;
};

// Walks one node, children last to first, and returns whether the node
// itself is deleted. Its repairs come after its children's, so every path
// stays valid when the repairs are applied in order: a deletion moves only
// later siblings, already repaired, and an insertion at a container's
// start only its children, also already repaired.
const walk = (
  node: unknown,
  path: number[],
  repairs: DocumentContentRepair[],
): boolean => {
  if (!isJsonObject(node) || typeof node["type"] !== "string") {
    return false;
  }

  const nodeType = node["type"];

  if (!CONTAINERS.has(nodeType)) {
    return false;
  }

  const children = Array.isArray(node["content"]) ? node["content"] : [];
  const remaining: unknown[] = [];

  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child: unknown = children[index];

    if (!walk(child, [...path, index], repairs)) {
      remaining.unshift(child);
    }
  }

  if (TABLE_CELLS.has(nodeType) && hasMismatchedColumnWidth(node["attrs"])) {
    repairs.push({ key: "colwidth", nodeType, path, type: "remove-attribute" });
  }

  if (remaining.length === 0) {
    if (DELETE_WHEN_EMPTY.has(nodeType) && path.length > 0) {
      repairs.push({ nodeType, path, type: "delete" });

      return true;
    }

    if (PARAGRAPH_WHEN_EMPTY.has(nodeType)) {
      repairs.push({ nodeType, path, type: "insert-paragraph" });
    }

    return false;
  }

  if (STARTS_WITH_PARAGRAPH.has(nodeType) && !isParagraph(remaining[0])) {
    repairs.push({ nodeType, path, type: "insert-paragraph" });
  }

  return false;
};

// The structural repairs a document's JSON needs before the content schema
// accepts it, for the rules a merge of valid edits can break: child counts
// and the paragraph a list item or callout opens with, and a table cell's
// column widths. Nothing else is repaired. Unknown nodes, marks and
// attribute values, refused links and size are rules no merge breaks; they
// stay for the schema to refuse. A repair only deletes a container left
// with no child, inserts an empty paragraph, or drops a cell's colwidth.
const getDocumentContentRepairs = (
  content: unknown,
): DocumentContentRepair[] => {
  const repairs: DocumentContentRepair[] = [];

  walk(content, [], repairs);

  return repairs;
};

export { getDocumentContentRepairs };
