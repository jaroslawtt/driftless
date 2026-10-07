import { DocumentNodeType } from "@shared/index";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
  TableView,
} from "@tiptap/extension-table";
import {
  type DOMOutputSpec,
  type Node as ProseMirrorNode,
  type TagParseRule,
} from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { isInTable, tableEditingKey } from "@tiptap/pm/tables";
import { type EditorView } from "@tiptap/pm/view";
import { type Attributes } from "@tiptap/react";
import { TABLE_COLUMN_WIDTH } from "../constants/constants";
import { hasRemoteChange } from "../helpers/has-remote-change.helper";
import {
  getChangedRanges,
  getPastedCellLayout,
  normalizeColumnWidths,
  normalizeTableSpan,
} from "../helpers/helpers";

// What makes a reader's table wrapper a named, focusable region: a table
// wider than the text column scrolls inside it, and a reader (a viewer's
// editor, the static render before mount) scrolls it with the arrow keys,
// in Safari too, which does not focus a scroll container by itself. In an
// editable editor the caret moves through the cells and scrolls them into
// view, so the wrapper stays out of the tab order there. As the reader's
// code block (CodeBlockView). Spelled tabIndex: the static render hands
// these to React, which knows no "tabindex" prop; in the DOM an HTML
// attribute name is case-insensitive, so it is tabindex there.
const READER_WRAPPER_ATTRIBUTES = {
  tabIndex: "0",
  role: "region",
  "aria-label": "Table",
} as const;

type WrapperSpec = readonly ["div", Record<string, string>, DOMOutputSpec];

// renderWrapper's output: ["div", { class: "tableWrapper" }, table].
const isWrapperSpec = (spec: DOMOutputSpec): spec is WrapperSpec => {
  return (
    Array.isArray(spec) &&
    spec[0] === "div" &&
    typeof spec[1] === "object" &&
    spec[1] !== null
  );
};

// The list items whose Shift+Tab lifts them (StarterKit's list item and
// ChecklistItem).
const LIST_ITEM_TYPES: ReadonlySet<string> = new Set([
  DocumentNodeType.LIST_ITEM,
  DocumentNodeType.TASK_ITEM,
]);

// Tiptap's node view (div.tableWrapper > table > colgroup + tbody), with
// the reader's attributes on the wrapper when the editor is not editable.
class DocumentTableView extends TableView {
  public constructor(
    node: ProseMirrorNode,
    cellMinWidth: number,
    view: EditorView,
    HTMLAttributes?: Record<string, unknown>,
  ) {
    super(node, cellMinWidth, view, HTMLAttributes);

    if (!view.editable) {
      for (const [name, value] of Object.entries(READER_WRAPPER_ATTRIBUTES)) {
        this.dom.setAttribute(name, value);
      }
    }
  }
}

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

// The widths a cell's own colwidth attribute gives (the editor's HTML,
// "120,0"), else the pasted table's <col> widths of the columns the cell
// covers (Google Docs, Excel).
const readColumnWidths = (element: HTMLElement): (number | undefined)[] => {
  const own = element.getAttribute("colwidth");

  return own === null || own === ""
    ? getPastedCellLayout(element).colgroupWidths
    : own.split(",").map((width) => Number.parseInt(width, 10));
};

// The attributes of a header cell and a body cell (ADR-0009, decisions 3
// and 7): colspan, rowspan and colwidth, each read from pasted HTML only
// as a value the documents API accepts (a colspan="99" is 50 at most, and
// no more than the columns the table really has from the cell on; a
// colwidth="99999" is 2000, a width without a number is none). Tiptap's
// fourth attribute, align, is left out: alignment belongs to the
// paragraphs in the cell (textAlign), which the API stores.
const CELL_ATTRIBUTES: Attributes = {
  colspan: {
    default: 1,
    parseHTML: (element: HTMLElement): number => {
      return getPastedCellLayout(element).colspan;
    },
  },
  rowspan: {
    default: 1,
    parseHTML: (element: HTMLElement): number => {
      return getPastedCellLayout(element).rowspan;
    },
  },
  colwidth: {
    default: null,
    parseHTML: (element: HTMLElement): null | number[] => {
      return normalizeColumnWidths(
        readColumnWidths(element),
        getPastedCellLayout(element).colspan,
      );
    },
  },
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
    return CELL_ATTRIBUTES;
  },

  parseHTML() {
    return getCellParseRules("td", this.parent?.());
  },
});

// A header cell is a column header: the only header the editor makes is
// the header row ("Header row" in the Table menu; there is no header
// column), so every th says scope="col", in the editor and in the static
// render alike.
const DocumentTableHeader = TableHeader.extend({
  content: "paragraph+",

  addAttributes() {
    return CELL_ATTRIBUTES;
  },

  parseHTML() {
    return getCellParseRules("th", this.parent?.());
  },
}).configure({ HTMLAttributes: { scope: "col" } });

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
//
// A reader's wrapper is a focusable region (READER_WRAPPER_ATTRIBUTES): the
// node view adds it when the editor is not editable, and renderHTML always,
// since its HTML is the static render, drawn before any editor exists.
//
// Shift+Tab in the first cell stays in the table when the table sits in a
// list item: goToPreviousCell has nowhere to go, and the list item's own
// Shift+Tab, next in line, would lift the whole item out of its list.
const DocumentTable = Table.extend({
  renderHTML(properties) {
    const spec: DOMOutputSpec = this.parent?.(properties) ?? ["table", 0];

    if (!isWrapperSpec(spec)) {
      return spec;
    }

    const [, attributes, table] = spec;

    return ["div", { ...attributes, ...READER_WRAPPER_ATTRIBUTES }, table];
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Shift-Tab": (): boolean => {
        if (this.editor.commands.goToPreviousCell()) {
          return true;
        }

        const { state } = this.editor;
        const { $from } = state.selection;

        if (!isInTable(state)) {
          return false;
        }

        for (let depth = $from.depth; depth > 0; depth -= 1) {
          if (LIST_ITEM_TYPES.has($from.node(depth).type.name)) {
            return true;
          }
        }

        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    // prosemirror-tables' tableEditing fixes a table whose rows are not
    // rectangular (fixTables) in its appendTransaction. Two clients that
    // add a row and a column at once merge into such a table, and both
    // would fix it, each with cells of its own (ADR-0010, decision 13): the
    // fix is left to an editor's own edits, as for the normalizers here.
    const parentPlugins = (this.parent?.() ?? []).map((plugin) => {
      const appendTransaction = plugin.spec.appendTransaction;

      return plugin.spec.key !== tableEditingKey ||
        appendTransaction === undefined
        ? plugin
        : new Plugin({
            ...plugin.spec,
            appendTransaction: (
              transactions,
              oldState,
              newState,
            ): null | Transaction | undefined => {
              return hasRemoteChange(transactions)
                ? null
                : appendTransaction(transactions, oldState, newState);
            },
          });
    });

    return [
      ...parentPlugins,
      new Plugin({
        key: normalizeCellsPluginKey,
        appendTransaction: (
          transactions,
          oldState,
          newState,
        ): null | Transaction => {
          // A received change is normalized by the client that made it
          // (hasRemoteChange).
          if (
            !transactions.some((transaction) => transaction.docChanged) ||
            hasRemoteChange(transactions)
          ) {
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
  cellMinWidth: TABLE_COLUMN_WIDTH.MIN,
  View: DocumentTableView,
});

export {
  DocumentTable,
  DocumentTableCell,
  DocumentTableHeader,
  TableRow as DocumentTableRow,
};
