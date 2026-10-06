import { DocumentNodeType } from "../../../../documents/documents";
import {
  type DocumentContentRepair,
  type DocumentContentRepairInsert,
} from "../../types/types";

type JsonObject = Record<string, unknown>;

// Containers that a merge of two valid edits can leave without a child: A
// deletes the first item of a two-item list, B the second, and the merged
// list has none. The content schema refuses them; each gets its smallest
// valid child at its start (ADR-0010, «Уточнение 2026-10-06»). Nothing is
// deleted: a third client's item typed into that list at the same time
// still has its list when it arrives.
const CHILD_WHEN_EMPTY: ReadonlyMap<string, DocumentContentRepairInsert> =
  new Map([
    [DocumentNodeType.DOC, "paragraph"],
    [DocumentNodeType.BLOCKQUOTE, "paragraph"],
    [DocumentNodeType.CALLOUT, "paragraph"],
    [DocumentNodeType.LIST_ITEM, "paragraph"],
    [DocumentNodeType.TASK_ITEM, "paragraph"],
    [DocumentNodeType.TABLE_CELL, "paragraph"],
    [DocumentNodeType.TABLE_HEADER, "paragraph"],
    [DocumentNodeType.BULLET_LIST, "listItem"],
    [DocumentNodeType.ORDERED_LIST, "listItem"],
    [DocumentNodeType.TASK_LIST, "taskItem"],
    [DocumentNodeType.TABLE, "tableRow"],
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
  ...CHILD_WHEN_EMPTY.keys(),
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

// Walks one node, children last to first, its own repairs after theirs, so
// every path stays valid when the repairs are applied in order: an insert
// at a container's start moves only that container's children, already
// repaired.
const walk = (
  node: unknown,
  path: number[],
  repairs: DocumentContentRepair[],
): void => {
  if (!isJsonObject(node) || typeof node["type"] !== "string") {
    return;
  }

  const nodeType = node["type"];

  if (!CONTAINERS.has(nodeType)) {
    return;
  }

  const children = Array.isArray(node["content"]) ? node["content"] : [];

  for (let index = children.length - 1; index >= 0; index -= 1) {
    walk(children[index], [...path, index], repairs);
  }

  if (TABLE_CELLS.has(nodeType) && hasMismatchedColumnWidth(node["attrs"])) {
    repairs.push({ key: "colwidth", nodeType, path, type: "remove-attribute" });
  }

  const insert = CHILD_WHEN_EMPTY.get(nodeType);

  if (children.length === 0 && insert !== undefined) {
    repairs.push({ insert, nodeType, path, type: "insert" });

    return;
  }

  if (STARTS_WITH_PARAGRAPH.has(nodeType) && !isParagraph(children[0])) {
    repairs.push({ insert: "paragraph", nodeType, path, type: "insert" });
  }
};

// The structural repairs a document's JSON needs before the content schema
// accepts it, for the rules a merge of valid edits can break: child counts,
// the paragraph a list item or callout opens with, and a table cell's
// column widths. Nothing else is repaired. Unknown nodes, marks and
// attribute values, refused links and size are rules no merge breaks; they
// stay for the schema to refuse. A repair only inserts the smallest valid
// child at a container's start or drops a cell's colwidth.
const getDocumentContentRepairs = (
  content: unknown,
): DocumentContentRepair[] => {
  const repairs: DocumentContentRepair[] = [];

  walk(content, [], repairs);

  return repairs;
};

export { getDocumentContentRepairs };
