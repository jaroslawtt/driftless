import {
  type DiffBlock,
  type DiffNode,
  type DocumentDiff,
  type DiffPartKind,
} from "@shared/index";
import { type JSONContent } from "@tiptap/react";

// The "comparison document" of ADR-0027, decision 3: the later version's
// Tiptap JSON with the removed pieces put back where they were. Inserted
// text carries the `diffInsert` mark and deleted text the `diffDelete`
// mark (extensions/document-diff.extension.ts); a block wholly inserted or
// deleted, or whose formatting changed, carries `diff` attributes. Pieces
// of one change (a run of deletions and insertions with nothing equal
// between them) share a `change` number, counted from 0 in document order;
// that is what "Change 3 of 12" counts. The tree is drawn by the same
// StaticDocumentContent as a version, with the preview's extension list.

type Mark = { type: string; attrs?: Record<string, unknown> };

type Unit = { isBreak: boolean; marks: Mark[] | undefined; text: string };

type ComparisonDocument = { changeCount: number; content: JSONContent };

type Context = {
  changes: number;
  isOpen: boolean;
  // How many times a change was opened or continued: a container whose
  // formatting changed and whose children did not touch it owns a change.
  touches: number;
};

const getMarkName = (kind: "delete" | "insert"): string => {
  return kind === "insert" ? "diffInsert" : "diffDelete";
};

const openChange = (context: Context): number => {
  context.touches += 1;

  if (!context.isOpen) {
    context.changes += 1;
    context.isOpen = true;
  }

  return context.changes - 1;
};

const closeChange = (context: Context): void => {
  context.isOpen = false;
};

const toJson = (node: DiffNode): JSONContent => {
  // A validated document node; only exactOptionalPropertyTypes keeps its
  // type apart from JSONContent.
  return node as JSONContent;
};

// A copy of the node with every text piece of it marked as inserted or
// deleted; the first piece of each text block carries the visible sign.
const markWhole = (
  node: JSONContent,
  kind: "delete" | "insert",
): JSONContent => {
  const children = node.content;

  if (children === undefined) {
    return node;
  }

  const hasInline = children.some((child) => {
    return child.type === "text" || child.type === "hardBreak";
  });
  let isFirst = true;

  return {
    ...node,
    content: children.map((child) => {
      if (child.type === "text") {
        const first = isFirst;

        isFirst = false;

        return {
          ...child,
          marks: [
            ...(child.marks ?? []),
            { type: getMarkName(kind), attrs: { change: null, first } },
          ],
        };
      }

      return hasInline ? child : markWhole(child, kind);
    }),
  };
};

const withAttributes = (
  node: JSONContent,
  attributes: Record<string, unknown>,
): JSONContent => {
  return { ...node, attrs: { ...node.attrs, ...attributes } };
};

const markBlock = (
  node: DiffNode,
  kind: "delete" | "insert",
  context: Context,
): JSONContent => {
  const change = openChange(context);

  return withAttributes(markWhole(toJson(node), kind), {
    diff: kind,
    diffChange: change,
  });
};

// The characters of a text block, each with the marks of its text node: a
// hard break is the one character "\n" the diff reads it as.
const getUnits = (node: DiffNode): Unit[] => {
  const units: Unit[] = [];

  for (const child of toJson(node).content ?? []) {
    if (child.type === "hardBreak") {
      units.push({ isBreak: true, marks: child.marks, text: "\n" });
    } else if (child.type === "text" && child.text !== undefined) {
      for (let index = 0; index < child.text.length; index += 1) {
        units.push({
          isBreak: false,
          marks: child.marks,
          text: child.text.charAt(index),
        });
      }
    }
  }

  return units;
};

const getMarksKey = (marks: Mark[] | undefined): string => {
  return JSON.stringify(marks ?? []);
};

// Takes `length` units from the cursor and writes them as inline nodes,
// grouped by marks; `extra` is the change mark of an inserted or deleted
// piece (its first node carries the sign).
const emitUnits = (
  units: Unit[],
  cursor: { value: number },
  length: number,
  extra: { kind: "delete" | "insert"; change: number } | null,
): JSONContent[] => {
  const nodes: JSONContent[] = [];
  let isFirst = true;
  let buffer = "";
  let bufferMarks: Mark[] | undefined;

  const flush = (): void => {
    if (buffer === "") {
      return;
    }

    const marks = [
      ...(bufferMarks ?? []),
      ...(extra === null
        ? []
        : [
            {
              type: getMarkName(extra.kind),
              attrs: { change: extra.change, first: isFirst },
            },
          ]),
    ];

    isFirst = false;
    nodes.push({
      type: "text",
      text: buffer,
      ...(marks.length === 0 ? {} : { marks }),
    });
    buffer = "";
  };

  for (const unit of units.slice(cursor.value, cursor.value + length)) {
    if (unit.isBreak) {
      flush();

      const marks =
        extra === null
          ? unit.marks
          : [
              ...(unit.marks ?? []),
              {
                type: getMarkName(extra.kind),
                attrs: { change: extra.change, first: false },
              },
            ];

      nodes.push({
        type: "hardBreak",
        ...(marks === undefined ? {} : { marks }),
      });
    } else {
      if (
        buffer !== "" &&
        getMarksKey(unit.marks) !== getMarksKey(bufferMarks)
      ) {
        flush();
      }

      bufferMarks = unit.marks;
      buffer += unit.text;
    }
  }

  flush();
  cursor.value += length;

  return nodes;
};

const buildTextContent = (
  before: DiffNode,
  after: DiffNode,
  parts: { kind: DiffPartKind; text: string }[],
  context: Context,
): JSONContent[] => {
  const beforeUnits = getUnits(before);
  const afterUnits = getUnits(after);
  const beforeCursor = { value: 0 };
  const afterCursor = { value: 0 };
  const content: JSONContent[] = [];

  for (const part of parts) {
    if (part.kind === "equal") {
      closeChange(context);
      beforeCursor.value += part.text.length;
      content.push(
        ...emitUnits(afterUnits, afterCursor, part.text.length, null),
      );
    } else if (part.kind === "insert") {
      content.push(
        ...emitUnits(afterUnits, afterCursor, part.text.length, {
          kind: "insert",
          change: openChange(context),
        }),
      );
    } else {
      content.push(
        ...emitUnits(beforeUnits, beforeCursor, part.text.length, {
          kind: "delete",
          change: openChange(context),
        }),
      );
    }
  }

  return content;
};

// A code block's lines: a changed line is one whole piece with the sign,
// the line breaks between them stay plain.
const buildLinesContent = (
  lines: { kind: DiffPartKind; text: string }[],
  context: Context,
): JSONContent[] => {
  const content: JSONContent[] = [];

  lines.forEach((line, index) => {
    if (index > 0) {
      content.push({ type: "text", text: "\n" });
    }

    // An empty line has nothing to mark: it neither starts nor ends a change.
    if (line.text === "") {
      return;
    }

    if (line.kind === "equal") {
      closeChange(context);
      content.push({ type: "text", text: line.text });

      return;
    }

    content.push({
      type: "text",
      text: line.text,
      marks: [
        {
          type: getMarkName(line.kind),
          attrs: { change: openChange(context), first: true },
        },
      ],
    });
  });

  return content;
};

const convertBlocks = (
  blocks: DiffBlock[],
  context: Context,
): JSONContent[] => {
  const result: JSONContent[] = [];

  for (const block of blocks) {
    if (block.kind === "equal") {
      closeChange(context);
      result.push(toJson(block.node));
    } else if (block.kind === "insert" || block.kind === "delete") {
      result.push(markBlock(block.node, block.kind, context));
    } else if (block.body.type === "replaced") {
      result.push(
        markBlock(block.before, "delete", context),
        markBlock(block.after, "insert", context),
      );
    } else {
      result.push(convertModified(block, context));
    }
  }

  return result;
};

const convertModified = (
  block: Extract<DiffBlock, { kind: "modify" }>,
  context: Context,
): JSONContent => {
  const { after, before, body, formatting } = block;
  const node = toJson(after);
  const touchesBefore = context.touches;
  let content: JSONContent[] | undefined;

  if (body.type === "text") {
    content = buildTextContent(before, after, body.parts, context);
    closeChange(context);
  } else if (body.type === "lines") {
    content = buildLinesContent(body.lines, context);
    closeChange(context);
  } else if (body.type === "children") {
    content = convertBlocks(body.children, context);
  }

  const attributes: Record<string, unknown> = {};

  if (formatting) {
    attributes["diff"] = "modify";
    attributes["diffFormatting"] = true;

    // Nothing inside changed: the formatting is the change.
    if (context.touches === touchesBefore) {
      closeChange(context);
      attributes["diffChange"] = openChange(context);
      closeChange(context);
    }
  }

  const result =
    Object.keys(attributes).length === 0
      ? node
      : withAttributes(node, attributes);

  return content === undefined ? result : { ...result, content };
};

const buildDiffDocument = (diff: DocumentDiff): ComparisonDocument => {
  const context: Context = { changes: 0, isOpen: false, touches: 0 };
  const content = convertBlocks(diff.blocks, context);

  return {
    changeCount: context.changes,
    content: { type: "doc", content },
  };
};

export { buildDiffDocument, type ComparisonDocument };
