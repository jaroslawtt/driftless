import {
  DOCUMENT_DIFF_LIMITS,
  type DocumentDiffLimits,
} from "../../constants/constants";
import {
  type DiffBlock,
  type DiffBody,
  type DiffNode,
  type DiffPartKind,
  type DocumentContent,
  type DocumentDiff,
  type DocumentDiffOptions,
} from "../../types/types";
import { canonicalize } from "./canonicalize.helper";
import { getNodeShape, type NodeShape } from "./get-node-shape.helper";
import {
  diffSequences,
  type EditOp,
  OP_DELETE,
  OP_EQUAL,
  OP_INSERT,
  type WorkMeter,
} from "./myers-diff.helper";
import { tokenizeInline } from "./tokenize-inline.helper";

// diffDocumentContent (ADR-0027). Pure, no DOM: two validated documents in,
// the blocks of the later one with the removed ones put back in their
// places out. The text of the earlier side is the `equal` and `delete`
// parts, the text of the later one the `equal` and `insert` parts.

type Context = {
  budget: number;
  canonicalCache: WeakMap<object, string>;
  elementIds: Map<string, number>;
  idCache: WeakMap<object, number>;
  isLimited: boolean;
  keyIds: Map<string, number>;
  limits: DocumentDiffLimits;
};

type TextResult = { body: DiffBody; formatting: boolean };

const intern = (table: Map<string, number>, value: string): number => {
  let id = table.get(value);

  if (id === undefined) {
    id = table.size;
    table.set(value, id);
  }

  return id;
};

const getNodeId = (node: DiffNode, context: Context): number => {
  let id = context.idCache.get(node);

  if (id === undefined) {
    id = intern(context.elementIds, canonicalize(node, context.canonicalCache));
    context.idCache.set(node, id);
  }

  return id;
};

// The attributes of a node as a string, null and undefined as missing: the
// default alignment is stored as no attribute and the editor writes null.
const getAttributesSignature = (node: DiffNode): string => {
  if (!("attrs" in node) || node.attrs === undefined) {
    return "";
  }

  const entries = Object.entries(node.attrs).filter(([, value]) => {
    return value !== null && value !== undefined;
  });

  return entries.length === 0
    ? ""
    : canonicalize(Object.fromEntries(entries), new WeakMap());
};

const getWordRunLimit = (context: Context): number => {
  return Math.min(
    context.limits.wordMaxD,
    Math.floor(Math.sqrt(Math.max(0, context.budget))),
  );
};

// Runs Myers over token ids within the word budget: null (and the document
// marked limited) when the distance is over the limit or the budget is spent.
const diffWithinBudget = (
  first: number[],
  second: number[],
  context: Context,
): EditOp[] | null => {
  const meter: WorkMeter = { work: 0 };
  const ops = diffSequences(first, second, getWordRunLimit(context), meter);

  context.budget -= meter.work;

  if (ops === null) {
    context.isLimited = true;
  }

  return ops;
};

const pushPart = (
  parts: { kind: DiffPartKind; text: string }[],
  kind: DiffPartKind,
  text: string,
): void => {
  const last = parts.at(-1);

  if (last?.kind === kind) {
    last.text += text;
  } else {
    parts.push({ kind, text });
  }
};

const diffText = (
  first: Extract<NodeShape, { kind: "text" }>,
  second: Extract<NodeShape, { kind: "text" }>,
  context: Context,
): TextResult | null => {
  const firstTokens = tokenizeInline(first.inline);
  const secondTokens = tokenizeInline(second.inline);
  const ops = diffWithinBudget(
    firstTokens.map((token) => intern(context.elementIds, token.key)),
    secondTokens.map((token) => intern(context.elementIds, token.key)),
    context,
  );

  if (ops === null) {
    return null;
  }

  const parts: { kind: DiffPartKind; text: string }[] = [];
  let formatting = false;
  let firstIndex = 0;
  let secondIndex = 0;

  for (const op of ops) {
    if (op === OP_EQUAL) {
      const before = firstTokens[firstIndex];
      const after = secondTokens[secondIndex];

      if (before !== undefined && after !== undefined) {
        formatting ||= before.marks !== after.marks;
        pushPart(parts, "equal", after.text);
      }

      firstIndex += 1;
      secondIndex += 1;
    } else if (op === OP_DELETE) {
      pushPart(parts, "delete", firstTokens[firstIndex]?.text ?? "");
      firstIndex += 1;
    } else {
      pushPart(parts, "insert", secondTokens[secondIndex]?.text ?? "");
      secondIndex += 1;
    }
  }

  return { body: { type: "text", parts }, formatting };
};

const diffLines = (
  first: Extract<NodeShape, { kind: "lines" }>,
  second: Extract<NodeShape, { kind: "lines" }>,
  context: Context,
): TextResult | null => {
  const split = (text: string): string[] =>
    text === "" ? [] : text.split("\n");
  const firstLines = split(first.text);
  const secondLines = split(second.text);
  const ops = diffWithinBudget(
    firstLines.map((line) => intern(context.elementIds, line)),
    secondLines.map((line) => intern(context.elementIds, line)),
    context,
  );

  if (ops === null) {
    return null;
  }

  const lines: { kind: DiffPartKind; text: string }[] = [];
  let firstIndex = 0;
  let secondIndex = 0;

  for (const op of ops) {
    if (op === OP_EQUAL) {
      lines.push({ kind: "equal", text: secondLines[secondIndex] ?? "" });
      firstIndex += 1;
      secondIndex += 1;
    } else if (op === OP_DELETE) {
      lines.push({ kind: "delete", text: firstLines[firstIndex] ?? "" });
      firstIndex += 1;
    } else {
      lines.push({ kind: "insert", text: secondLines[secondIndex] ?? "" });
      secondIndex += 1;
    }
  }

  return { body: { type: "lines", lines }, formatting: false };
};

const isUnchanged = (body: DiffBody): boolean => {
  switch (body.type) {
    case "text": {
      return body.parts.every((part) => part.kind === "equal");
    }

    case "lines": {
      return body.lines.every((line) => line.kind === "equal");
    }

    case "children": {
      return body.children.every((child) => child.kind === "equal");
    }

    case "atom":
    case "replaced": {
      return false;
    }

    default: {
      const exhaustive: never = body;

      return exhaustive;
    }
  }
};

// A pair of nodes of one key whose canonical forms differ.
const modifyBlock = (
  before: DiffNode,
  after: DiffNode,
  context: Context,
): DiffBlock => {
  const first = getNodeShape(before);
  const second = getNodeShape(after);
  const attributesChanged =
    getAttributesSignature(before) !== getAttributesSignature(after);
  let result: TextResult | null = null;

  if (first.kind === "text" && second.kind === "text") {
    result = diffText(first, second, context);
  } else if (first.kind === "lines" && second.kind === "lines") {
    result = diffLines(first, second, context);
  } else if (first.kind === "children" && second.kind === "children") {
    result = {
      body: {
        type: "children",
        children: diffBlocks(first.children, second.children, context),
      },
      formatting: false,
    };
  } else {
    result = { body: { type: "atom" }, formatting: false };
  }

  if (result === null) {
    return {
      kind: "modify",
      before,
      after,
      formatting: attributesChanged,
      body: { type: "replaced" },
    };
  }

  const formatting = attributesChanged || result.formatting;

  // Equal text, marks and attributes under another canonical string (a key
  // the schema treats as a default): nothing a reader could see.
  if (!formatting && isUnchanged(result.body)) {
    return { kind: "equal", node: after };
  }

  return { kind: "modify", before, after, formatting, body: result.body };
};

// The window's nodes paired by position, in order, when the work limit
// keeps the matching from running: same key pairs, anything else is a
// deletion and an insertion.
const pairByPosition = (
  first: DiffNode[],
  second: DiffNode[],
  context: Context,
): DiffBlock[] => {
  const blocks: DiffBlock[] = [];
  const length = Math.max(first.length, second.length);

  for (let index = 0; index < length; index += 1) {
    const before = first[index];
    const after = second[index];

    if (before !== undefined && after !== undefined) {
      if (getNodeId(before, context) === getNodeId(after, context)) {
        blocks.push({ kind: "equal", node: after });
      } else if (getNodeShape(before).key === getNodeShape(after).key) {
        blocks.push(modifyBlock(before, after, context));
      } else {
        blocks.push({ kind: "delete", node: before });
        blocks.push({ kind: "insert", node: after });
      }
    } else if (before !== undefined) {
      blocks.push({ kind: "delete", node: before });
    } else if (after !== undefined) {
      blocks.push({ kind: "insert", node: after });
    }
  }

  return blocks;
};

// The deleted blocks (`first`) and inserted blocks (`second`) between two
// equal anchors, paired by the type of node (ADR-0027, decision 2, step 2).
const diffWindow = (
  first: DiffNode[],
  second: DiffNode[],
  context: Context,
): DiffBlock[] => {
  if (second.length === 0) {
    return first.map((node) => ({ kind: "delete", node }));
  }

  if (first.length === 0) {
    return second.map((node) => ({ kind: "insert", node }));
  }

  const keysOf = (nodes: DiffNode[]): number[] => {
    return nodes.map((node) => {
      return intern(context.keyIds, getNodeShape(node).key);
    });
  };
  const ops = diffSequences(
    keysOf(first),
    keysOf(second),
    context.limits.blockMaxD,
  );

  if (ops === null) {
    context.isLimited = true;

    return pairByPosition(first, second, context);
  }

  const blocks: DiffBlock[] = [];
  let firstIndex = 0;
  let secondIndex = 0;

  for (const op of ops) {
    const before = first[firstIndex];
    const after = second[secondIndex];

    if (op === OP_EQUAL && before !== undefined && after !== undefined) {
      blocks.push(modifyBlock(before, after, context));
      firstIndex += 1;
      secondIndex += 1;
    } else if (op === OP_DELETE && before !== undefined) {
      blocks.push({ kind: "delete", node: before });
      firstIndex += 1;
    } else if (op === OP_INSERT && after !== undefined) {
      blocks.push({ kind: "insert", node: after });
      secondIndex += 1;
    }
  }

  return blocks;
};

const diffBlocks = (
  first: DiffNode[],
  second: DiffNode[],
  context: Context,
): DiffBlock[] => {
  const ops = diffSequences(
    first.map((node) => getNodeId(node, context)),
    second.map((node) => getNodeId(node, context)),
    context.limits.blockMaxD,
  );

  if (ops === null) {
    // Too many changes among the blocks: the common start and end stay
    // equal, the rest is paired by position.
    context.isLimited = true;

    let start = 0;

    while (
      start < first.length &&
      start < second.length &&
      getNodeId(first[start] as DiffNode, context) ===
        getNodeId(second[start] as DiffNode, context)
    ) {
      start += 1;
    }

    let end = 0;

    while (
      end < first.length - start &&
      end < second.length - start &&
      getNodeId(first[first.length - 1 - end] as DiffNode, context) ===
        getNodeId(second[second.length - 1 - end] as DiffNode, context)
    ) {
      end += 1;
    }

    return [
      ...first
        .slice(0, start)
        .map((node): DiffBlock => ({ kind: "equal", node })),
      ...pairByPosition(
        first.slice(start, first.length - end),
        second.slice(start, second.length - end),
        context,
      ),
      ...first
        .slice(first.length - end)
        .map((node): DiffBlock => ({ kind: "equal", node })),
    ];
  }

  const blocks: DiffBlock[] = [];
  let removed: DiffNode[] = [];
  let added: DiffNode[] = [];
  let firstIndex = 0;
  let secondIndex = 0;

  const flush = (): void => {
    if (removed.length > 0 || added.length > 0) {
      blocks.push(...diffWindow(removed, added, context));
      removed = [];
      added = [];
    }
  };

  for (const op of ops) {
    if (op === OP_EQUAL) {
      flush();

      const node = second[secondIndex];

      if (node !== undefined) {
        blocks.push({ kind: "equal", node });
      }

      firstIndex += 1;
      secondIndex += 1;
    } else if (op === OP_DELETE) {
      const node = first[firstIndex];

      if (node !== undefined) {
        removed.push(node);
      }

      firstIndex += 1;
    } else {
      const node = second[secondIndex];

      if (node !== undefined) {
        added.push(node);
      }

      secondIndex += 1;
    }
  }

  flush();

  return blocks;
};

const countRuns = (
  items: { kind: DiffPartKind }[],
  summary: DocumentDiff["summary"],
): void => {
  let previous: DiffPartKind = "equal";

  for (const { kind } of items) {
    if (kind !== previous) {
      if (kind === "insert") {
        summary.insertions += 1;
      } else if (kind === "delete") {
        summary.deletions += 1;
      }
    }

    previous = kind;
  }
};

const summarize = (
  blocks: DiffBlock[],
  summary: DocumentDiff["summary"],
): void => {
  for (const block of blocks) {
    switch (block.kind) {
      case "equal": {
        break;
      }

      case "insert": {
        summary.insertions += 1;
        break;
      }

      case "delete": {
        summary.deletions += 1;
        break;
      }

      case "modify": {
        if (block.formatting) {
          summary.formatting += 1;
        }

        switch (block.body.type) {
          case "text": {
            countRuns(block.body.parts, summary);
            break;
          }

          case "lines": {
            countRuns(block.body.lines, summary);
            break;
          }

          case "children": {
            summarize(block.body.children, summary);
            break;
          }

          case "replaced": {
            summary.insertions += 1;
            summary.deletions += 1;
            break;
          }

          case "atom": {
            break;
          }

          default: {
            const exhaustive: never = block.body;

            return exhaustive;
          }
        }

        break;
      }

      default: {
        const exhaustive: never = block;

        return exhaustive;
      }
    }
  }
};

const diffDocumentContent = (
  before: DocumentContent,
  after: DocumentContent,
  options: DocumentDiffOptions = {},
): DocumentDiff => {
  const limits: DocumentDiffLimits = {
    ...DOCUMENT_DIFF_LIMITS,
    ...options.limits,
  };
  const context: Context = {
    budget: limits.wordBudget,
    canonicalCache: new WeakMap(),
    elementIds: new Map(),
    idCache: new WeakMap(),
    isLimited: false,
    keyIds: new Map(),
    limits,
  };
  const blocks = diffBlocks(before.content, after.content, context);
  const summary = { insertions: 0, deletions: 0, formatting: 0 };

  summarize(blocks, summary);

  return { blocks, summary, limited: context.isLimited };
};

export { diffDocumentContent };
