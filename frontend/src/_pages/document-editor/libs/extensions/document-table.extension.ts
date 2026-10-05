import { DocumentNodeType } from "@shared/index";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import {
  type Node as ProseMirrorNode,
  type TagParseRule,
} from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { type Attributes } from "@tiptap/react";
import {
  getChangedRanges,
  normalizeColumnWidths,
  normalizeTableSpan,
} from "../helpers/helpers";

// The narrowest a column gets, in pixels: a column without a width starts
// here, and a drag stops here. Three columns of a new table fill the 640px
// text column; past eight the table scrolls inside its wrapper.
const TABLE_CELL_MIN_WIDTH = 80;

// Elements that end a line of text. In a pasted cell each becomes its own
// paragraph (its text kept, its kind dropped): a cell holds paragraphs only
// (ADR-0009, decision 7).
const BLOCK_TAGS: ReadonlySet<string> = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "CAPTION",
  "DD",
  "DETAILS",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "PRE",
  "SECTION",
  "SUMMARY",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

const isElement = (node: Node): node is Element => {
  return node.nodeType === ELEMENT_NODE;
};

const isBlank = (node: Node): boolean => {
  return node.nodeType === TEXT_NODE && (node.textContent ?? "").trim() === "";
};

// A pasted cell's content, rebuilt as paragraphs: a <p> is kept as it is
// (with its alignment and inline formatting), and the text of any other
// block — a heading, a list item, a quote, code, a nested table's cell — is
// gathered into a <p> of its own. Without this, ProseMirror would find no
// place for a list in a cell and close the table around it, splitting the
// pasted table in two.
const getCellParagraphs = (cell: HTMLElement): HTMLElement => {
  const result = cell.ownerDocument.createElement("div");
  let line: HTMLElement | null = null;

  const visit = (parent: Node): void => {
    for (const child of Array.from(parent.childNodes)) {
      if (isElement(child) && child.tagName === "P") {
        result.append(child.cloneNode(true));
        line = null;
        continue;
      }

      if (isElement(child) && BLOCK_TAGS.has(child.tagName)) {
        line = null;
        visit(child);
        line = null;
        continue;
      }

      if (line === null) {
        // Whitespace between blocks is markup layout, not a line of text.
        if (isBlank(child)) {
          continue;
        }

        line = cell.ownerDocument.createElement("p");
        result.append(line);
      }

      line.append(child.cloneNode(true));
    }
  };

  visit(cell);

  return result;
};

const readSpan = (element: HTMLElement, name: string): number => {
  return normalizeTableSpan(
    Number.parseInt(element.getAttribute(name) ?? "", 10),
  );
};

// The attributes of a header cell and a body cell (ADR-0009, decisions 3
// and 7): colspan, rowspan and colwidth, each read from pasted HTML only
// as a value the documents API accepts (a colspan="99" is 50, a
// colwidth="99999" is 2000, a width without a number is none). Tiptap's
// fourth attribute, align, is left out: alignment belongs to the
// paragraphs in the cell (textAlign), which the API stores.
const getCellAttributes = (parentAttributes: Attributes): Attributes => {
  const parseColumnWidths = parentAttributes["colwidth"]?.parseHTML;

  return {
    colspan: {
      default: 1,
      parseHTML: (element: HTMLElement): number => {
        return readSpan(element, "colspan");
      },
    },
    rowspan: {
      default: 1,
      parseHTML: (element: HTMLElement): number => {
        return readSpan(element, "rowspan");
      },
    },
    colwidth: {
      default: null,
      parseHTML: (element: HTMLElement): null | number[] => {
        return normalizeColumnWidths(
          parseColumnWidths?.(element),
          readSpan(element, "colspan"),
        );
      },
    },
  };
};

// A cell's parse rules: Tiptap's (an empty cell gets an empty paragraph),
// then the cell with its content rebuilt as paragraphs.
const getCellParseRules = (
  tag: "td" | "th",
  parentRules: readonly TagParseRule[] | undefined,
): TagParseRule[] => {
  const [emptyCellRule] = parentRules ?? [];

  return [
    ...(emptyCellRule === undefined ? [] : [emptyCellRule]),
    { tag, contentElement: getCellParagraphs },
  ];
};

const DocumentTableCell = TableCell.extend({
  content: "paragraph+",

  addAttributes() {
    return getCellAttributes(this.parent?.() ?? {});
  },

  parseHTML() {
    return getCellParseRules("td", this.parent?.());
  },
});

const DocumentTableHeader = TableHeader.extend({
  content: "paragraph+",

  addAttributes() {
    return getCellAttributes(this.parent?.() ?? {});
  },

  parseHTML() {
    return getCellParseRules("th", this.parent?.());
  },
});

const CELL_TYPES: ReadonlySet<string> = new Set([
  DocumentNodeType.TABLE_CELL,
  DocumentNodeType.TABLE_HEADER,
]);

const isSameWidths = (
  left: unknown,
  right: null | readonly number[],
): boolean => {
  if (left === null || right === null) {
    return left === right;
  }

  return (
    Array.isArray(left) &&
    left.length === right.length &&
    left.every((width, index) => width === right[index])
  );
};

const normalizeCellsPluginKey = new PluginKey("documentTableCells");

// Tiptap's table, with the wrapper its node view draws (div.tableWrapper)
// in its HTML too, so the static render before mount and a copied table
// have the same wrapper the editor shows, and the width does not jump at
// mount. Columns resize by dragging their edge (prosemirror-tables'
// columnResizing, only while the editor is editable: a viewer gets no
// handles), and the width is stored in the cells' colwidth.
//
// A drag ends wherever the pointer is: between two pixels, or past the
// widest column the API stores. After each change every cell's attributes
// are brought into the API's range (normalizeTableSpan,
// normalizeColumnWidths), however they got there — a drag, a paste, a
// command — or the next save would be a 422, as with a numbered list's
// start (DocumentOrderedList).
const DocumentTable = Table.extend({
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];

    return [
      ...parentPlugins,
      new Plugin({
        key: normalizeCellsPluginKey,
        appendTransaction: (
          transactions,
          oldState,
          newState,
        ): null | Transaction => {
          if (!transactions.some((transaction) => transaction.docChanged)) {
            return null;
          }

          const { tr, doc } = newState;
          const visited = new Set<number>();

          const normalizeCell = (
            node: ProseMirrorNode,
            position: number,
          ): boolean => {
            if (!CELL_TYPES.has(node.type.name)) {
              // Text holds no table: its blocks are not walked.
              return !node.isTextblock;
            }

            // Two changed ranges can share a cell.
            if (visited.has(position)) {
              return false;
            }

            visited.add(position);

            const colspan = normalizeTableSpan(node.attrs["colspan"]);
            const rowspan = normalizeTableSpan(node.attrs["rowspan"]);
            const colwidth = normalizeColumnWidths(
              node.attrs["colwidth"],
              colspan,
            );

            if (
              colspan !== node.attrs["colspan"] ||
              rowspan !== node.attrs["rowspan"] ||
              !isSameWidths(node.attrs["colwidth"], colwidth)
            ) {
              tr.setNodeMarkup(position, undefined, {
                ...node.attrs,
                colspan,
                rowspan,
                colwidth,
              });
            }

            return false;
          };

          // Only the cells the changes touched (a resize touches every
          // cell of its column), as DocumentCodeBlock does: typing in a
          // long document does not walk all of it.
          for (const { from, to } of getChangedRanges(
            oldState.doc,
            transactions,
          )) {
            doc.nodesBetween(
              Math.max(0, Math.min(from, doc.content.size)),
              Math.max(0, Math.min(to, doc.content.size)),
              normalizeCell,
            );
          }

          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
}).configure({
  resizable: true,
  renderWrapper: true,
  cellMinWidth: TABLE_CELL_MIN_WIDTH,
});

export {
  DocumentTable,
  DocumentTableCell,
  DocumentTableHeader,
  TableRow as DocumentTableRow,
};
