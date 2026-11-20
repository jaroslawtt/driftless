import { type DocumentDiffLimits } from "../constants/document-diff-limits.constant";
import {
  type DocumentBlockNode,
  type DocumentListItemNode,
  type DocumentTableCellNode,
  type DocumentTableRowNode,
  type DocumentTaskItemNode,
} from "./document-block-node.type";

// A node a diff block can hold: a block, or a container's child (list item,
// task item, table row, table cell).
type DiffNode =
  | DocumentBlockNode
  | DocumentListItemNode
  | DocumentTableCellNode
  | DocumentTableRowNode
  | DocumentTaskItemNode;

type DiffPartKind = "delete" | "equal" | "insert";

type DiffBody =
  | {
      type: "text";
      parts: { kind: DiffPartKind; text: string }[];
    }
  | { type: "children"; children: DiffBlock[] }
  | {
      type: "lines";
      lines: { kind: DiffPartKind; text: string }[];
    }
  | { type: "atom" }
  // The work limit: the block is shown as deleted and inserted.
  | { type: "replaced" };

type DiffBlock =
  | { kind: "equal"; node: DiffNode }
  | { kind: "insert"; node: DiffNode }
  | { kind: "delete"; node: DiffNode }
  | {
      kind: "modify";
      before: DiffNode;
      after: DiffNode;
      // Attributes of the node or marks of its text changed.
      formatting: boolean;
      body: DiffBody;
    };

type DocumentDiff = {
  blocks: DiffBlock[];
  summary: { insertions: number; deletions: number; formatting: number };
  // The work limit was reached somewhere: some blocks are `replaced`, or
  // block pairs were matched by position only.
  limited: boolean;
};

type DocumentDiffOptions = { limits?: Partial<DocumentDiffLimits> };

export {
  type DiffBlock,
  type DiffBody,
  type DiffNode,
  type DiffPartKind,
  type DocumentDiff,
  type DocumentDiffOptions,
};
