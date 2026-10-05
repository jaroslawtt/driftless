import { normalizeTableSpan } from "./normalize-table-cell.helper";

type PastedCellLayout = {
  // The span the cell keeps: at most the table's real column count from
  // the cell's first column.
  colspan: number;
  rowspan: number;
  // The width of each column the cell spans, from the table's <col>
  // elements (undefined where none is given).
  colgroupWidths: (number | undefined)[];
};

type TableLayout = {
  cells: Map<Element, { column: number; colspan: number; rowspan: number }>;
  colgroupWidths: (number | undefined)[];
};

// Each table is laid out once per parse, however many cells it has.
const layouts = new WeakMap<Element, TableLayout>();

const readSpan = (element: Element, name: string): number => {
  return normalizeTableSpan(
    Number.parseInt(element.getAttribute(name) ?? "", 10),
  );
};

// The widths the table's <col> elements give, one per column: a <col
// span="2" width="64"> (Excel writes these) covers two.
const getColgroupWidths = (table: Element): (number | undefined)[] => {
  const widths: (number | undefined)[] = [];

  for (const col of Array.from(
    table.querySelectorAll(":scope > colgroup > col"),
  )) {
    const width = Number.parseInt(col.getAttribute("width") ?? "", 10);

    for (let index = 0; index < readSpan(col, "span"); index += 1) {
      widths.push(Number.isNaN(width) ? undefined : width);
    }
  }

  return widths;
};

const getOwnRows = (table: Element): Element[] => {
  return Array.from(
    table.querySelectorAll(
      ":scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr",
    ),
  );
};

// Where each cell of a pasted table starts, counting the columns taken by
// cells to its left and by rowspans from rows above, and how far it may
// span. The table's real width is one past the last column any cell starts
// in: a colspan="99" (50 once clamped) in a three-column table keeps 3
// columns, not 50, and the rows around it are not padded with empty cells.
const layOutTable = (table: Element): TableLayout => {
  const starts = new Map<
    Element,
    { column: number; colspan: number; rowspan: number }
  >();
  // Rows still covered by a rowspan from above, per column.
  const covered: number[] = [];
  let width = 0;

  for (const row of getOwnRows(table)) {
    let column = 0;

    for (const cell of Array.from(row.children)) {
      if (cell.tagName !== "TD" && cell.tagName !== "TH") {
        continue;
      }

      while ((covered[column] ?? 0) > 0) {
        column += 1;
      }

      const colspan = readSpan(cell, "colspan");
      const rowspan = readSpan(cell, "rowspan");

      starts.set(cell, { column, colspan, rowspan });
      width = Math.max(width, column + 1);

      for (let offset = 0; offset < colspan; offset += 1) {
        // This row counts too: it is taken off below.
        covered[column + offset] = rowspan;
      }

      column += colspan;
    }

    for (let index = 0; index < covered.length; index += 1) {
      covered[index] = Math.max((covered[index] ?? 0) - 1, 0);
    }
  }

  const cells = new Map<
    Element,
    { column: number; colspan: number; rowspan: number }
  >();

  for (const [cell, start] of starts) {
    cells.set(cell, {
      ...start,
      colspan: Math.max(Math.min(start.colspan, width - start.column), 1),
    });
  }

  return { cells, colgroupWidths: getColgroupWidths(table) };
};

// A pasted cell's span and the <col> widths of the columns it covers,
// counted by column (earlier colspans and rowspans included), not by the
// cell's index in its row.
const getPastedCellLayout = (cell: HTMLElement): PastedCellLayout => {
  const table = cell.closest("table");
  const fallback = {
    colspan: readSpan(cell, "colspan"),
    rowspan: readSpan(cell, "rowspan"),
    colgroupWidths: [],
  };

  if (table === null) {
    return fallback;
  }

  const layout = layouts.get(table) ?? layOutTable(table);

  layouts.set(table, layout);

  const start = layout.cells.get(cell);

  if (start === undefined) {
    return fallback;
  }

  return {
    colspan: start.colspan,
    rowspan: start.rowspan,
    colgroupWidths: layout.colgroupWidths.slice(
      start.column,
      start.column + start.colspan,
    ),
  };
};

export { getPastedCellLayout };
