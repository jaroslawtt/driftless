import {
  type Blockquote,
  type Code,
  type Heading,
  type Html,
  type List,
  type ListItem,
  type Paragraph,
  type PhrasingContent,
  type Root,
  type RootContent,
  type Table,
  type TableCell,
  type TableRow,
} from "mdast";
import { gfmToMarkdown } from "mdast-util-gfm";
import { toMarkdown } from "mdast-util-to-markdown";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentExportOptions,
  type DocumentExportResult,
  type DocumentInlineNode,
  type DocumentMark,
  type DocumentParagraphNode,
  type DocumentTableCellNode,
} from "../../types/types";
import { createExportAttachmentCollector } from "../create-export-attachment-collector/create-export-attachment-collector.helper";
import { getLinkHref } from "../get-link-href/get-link-href.helper";

type Collector = ReturnType<typeof createExportAttachmentCollector>;

type Context = {
  collector: Collector;
  // A line break inside a table cell would end the row: it is written as
  // <br>.
  isInCell: boolean;
};

const ALERT_MARKERS = { info: "[!NOTE]", warning: "[!WARNING]" } as const;

const html = (value: string): Html => ({ type: "html", value });

const text = (value: string): PhrasingContent => ({ type: "text", value });

// Leading and trailing whitespace stays outside **bold**, _italic_ and ~~strike~~,
// where CommonMark would not read the emphasis.
const splitEdges = (
  value: string,
): { core: string; leading: string; trailing: string } => {
  const core = value.trim();

  if (core === "") {
    return { core: "", leading: value, trailing: "" };
  }

  const start = value.indexOf(core);

  return {
    core,
    leading: value.slice(0, start),
    trailing: value.slice(start + core.length),
  };
};

// Marks lost in Markdown (ADR-0025, decision 7): underline and highlight
// colour. Exhaustive over DocumentMark, so a new mark is a compile error here.
const wrapMark = (
  mark: DocumentMark,
  children: PhrasingContent[],
): PhrasingContent[] => {
  switch (mark.type) {
    case "bold": {
      return [{ type: "strong", children }];
    }

    case "italic": {
      return [{ type: "emphasis", children }];
    }

    case "strike": {
      return [{ type: "delete", children }];
    }

    case "link": {
      const url = getLinkHref(mark.attrs.href);

      return url === null ? children : [{ type: "link", url, children }];
    }

    case "code":
    case "highlight":
    case "underline": {
      return children;
    }

    default: {
      const exhaustive: never = mark;

      return exhaustive;
    }
  }
};

const getInlineNodes = (
  node: DocumentInlineNode,
  context: Context,
): PhrasingContent[] => {
  switch (node.type) {
    case "hardBreak": {
      return [context.isInCell ? html("<br>") : { type: "break" }];
    }

    case "text": {
      const marks = node.marks ?? [];
      const code = marks.some((mark) => mark.type === "code");
      const { core, leading, trailing } = splitEdges(node.text);
      const isWrapped = marks.some(
        (mark) =>
          mark.type === "bold" ||
          mark.type === "italic" ||
          mark.type === "strike",
      );
      // A mark that wraps the whole run, whitespace included, is fine for a
      // link and for code (its padding is the library's); emphasis marks wrap
      // the trimmed core only.
      let inner: PhrasingContent[] = code
        ? [{ type: "inlineCode", value: node.text }]
        : [text(isWrapped && core !== "" ? core : node.text)];

      for (const mark of marks) {
        inner = wrapMark(mark, inner);
      }

      if (!isWrapped || code || core === "") {
        return inner;
      }

      return [
        ...(leading === "" ? [] : [text(leading)]),
        ...inner,
        ...(trailing === "" ? [] : [text(trailing)]),
      ];
    }

    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};

const getInline = (
  content: DocumentInlineNode[] | undefined,
  context: Context,
): PhrasingContent[] => {
  return (content ?? []).flatMap((node) => getInlineNodes(node, context));
};

const getParagraph = (
  node: DocumentParagraphNode,
  context: Context,
): Paragraph => {
  return { type: "paragraph", children: getInline(node.content, context) };
};

const getCell = (cell: DocumentTableCellNode, context: Context): TableCell => {
  const cellContext = { ...context, isInCell: true };
  const children = cell.content.flatMap(
    (paragraph, index): PhrasingContent[] => [
      ...(index === 0 ? [] : [html("<br>")]),
      ...getInline(paragraph.content, cellContext),
    ],
  );

  return { type: "tableCell", children };
};

const getTable = (
  node: Extract<DocumentBlockNode, { type: "table" }>,
  context: Context,
): Table | null => {
  const rows = node.content.map((row): TableCell[] => {
    // A merged cell takes the place of the cells it covers: the columns after
    // it stay in their places (merging is lost, ADR-0025, decision 7).
    return (row.content ?? []).flatMap((cell) => [
      getCell(cell, context),
      ...Array.from(
        { length: Math.max(cell.attrs.colspan - 1, 0) },
        (): TableCell => ({ type: "tableCell", children: [] }),
      ),
    ]);
  });
  const columns = Math.max(0, ...rows.map((row) => row.length));

  if (columns === 0) {
    return null;
  }

  return {
    type: "table",
    align: Array.from({ length: columns }, () => null),
    children: rows.map(
      (cells): TableRow => ({
        type: "tableRow",
        children: [
          ...cells,
          ...Array.from(
            { length: columns - cells.length },
            (): TableCell => ({ type: "tableCell", children: [] }),
          ),
        ],
      }),
    ),
  };
};

// Exhaustive over DocumentBlockNode (ADR-0025): a new block without a branch
// is a compile error. A block with nothing to say is an empty list.
const getBlocks = (
  node: DocumentBlockNode,
  context: Context,
): RootContent[] => {
  switch (node.type) {
    case "paragraph": {
      return node.content === undefined || node.content.length === 0
        ? []
        : [getParagraph(node, context)];
    }

    case "heading": {
      const heading: Heading = {
        type: "heading",
        depth: node.attrs.level,
        children: getInline(node.content, context),
      };

      return heading.children.length === 0 ? [] : [heading];
    }

    case "blockquote": {
      const quote: Blockquote = {
        type: "blockquote",
        children: getChildren(node.content, context) as Blockquote["children"],
      };

      return [quote];
    }

    case "bulletList":
    case "orderedList": {
      const list: List = {
        type: "list",
        ordered: node.type === "orderedList",
        start: node.type === "orderedList" ? node.attrs.start : null,
        spread: false,
        children: node.content.map(
          (item): ListItem => ({
            type: "listItem",
            spread: false,
            children: getChildren(
              item.content,
              context,
            ) as ListItem["children"],
          }),
        ),
      };

      return [list];
    }

    case "taskList": {
      const list: List = {
        type: "list",
        ordered: false,
        start: null,
        spread: false,
        children: node.content.map(
          (item): ListItem => ({
            type: "listItem",
            spread: false,
            checked: item.attrs.checked,
            children: getChildren(
              item.content,
              context,
            ) as ListItem["children"],
          }),
        ),
      };

      return [list];
    }

    case "horizontalRule": {
      return [{ type: "thematicBreak" }];
    }

    case "codeBlock": {
      const code: Code = {
        type: "code",
        lang: node.attrs.language === "plaintext" ? null : node.attrs.language,
        value: (node.content ?? []).map((part) => part.text).join(""),
      };

      return [code];
    }

    case "callout": {
      const children = getChildren(node.content, context);

      return [
        {
          type: "blockquote",
          children: [
            html(ALERT_MARKERS[node.attrs.variant]),
            ...children,
          ] as Blockquote["children"],
        },
      ];
    }

    case "table": {
      const table = getTable(node, context);

      return table === null ? [] : [table];
    }

    case "image": {
      const resolved = context.collector.resolve(
        node.attrs.attachmentId,
        node.attrs.alt === "" ? "image" : node.attrs.alt,
      );

      return [
        {
          type: "paragraph",
          children: resolved.isAvailable
            ? [{ type: "image", url: resolved.href, alt: node.attrs.alt }]
            : [text(`File unavailable: ${resolved.name}`)],
        },
      ];
    }

    case "file": {
      const resolved = context.collector.resolve(
        node.attrs.attachmentId,
        node.attrs.name,
      );

      return [
        {
          type: "paragraph",
          children: resolved.isAvailable
            ? [
                {
                  type: "link",
                  url: resolved.href,
                  children: [text(resolved.name)],
                },
              ]
            : [text(`File unavailable: ${resolved.name}`)],
        },
      ];
    }

    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};

const getChildren = (
  nodes: DocumentBlockNode[],
  context: Context,
): RootContent[] => {
  return nodes.flatMap((node) => getBlocks(node, context));
};

// The document as GitHub-flavoured Markdown (ADR-0025, spec decisions 7 and
// 10). The tree is built here and written by mdast-util-to-markdown, which
// escapes the text. Lost: underline, highlight colour, alignment, the type of
// a numbered list, the merging and widths of table cells.
const contentToMarkdown = (
  content: DocumentContent,
  options: DocumentExportOptions,
): DocumentExportResult => {
  const collector = createExportAttachmentCollector(options);
  const root: Root = {
    type: "root",
    children: getChildren(content.content, { collector, isInCell: false }),
  };
  const markdown = toMarkdown(root, {
    extensions: [gfmToMarkdown()],
    bullet: "-",
    emphasis: "_",
    rule: "-",
    fences: true,
    listItemIndent: "one",
    incrementListMarker: true,
  });

  return {
    text: markdown,
    assets: collector.assets,
    report: collector.report,
  };
};

export { contentToMarkdown };
