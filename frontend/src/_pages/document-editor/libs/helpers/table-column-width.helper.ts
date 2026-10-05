import { DocumentNodeType } from "@shared/index";
import { isInTable, selectedRect, type TableRect } from "@tiptap/pm/tables";
import { type Editor } from "@tiptap/react";
import { TABLE_COLUMN_WIDTH } from "../constants/table-column-width.constant";

const TABLE_ROW: string = DocumentNodeType.TABLE_ROW;

type ColumnWidth = {
  // The column the selection starts in, and its width in pixels.
  column: number;
  width: number;
};

// The stored width of a column: the first cell over it that has one.
const getStoredWidth = (rect: TableRect, column: number): null | number => {
  const { map, table } = rect;

  for (let row = 0; row < map.height; row += 1) {
    const position = map.map[row * map.width + column];
    const cell = position === undefined ? null : table.nodeAt(position);
    const widths: unknown = cell?.attrs["colwidth"];

    if (position !== undefined && Array.isArray(widths)) {
      const width: unknown = widths[column - map.colCount(position)];

      if (typeof width === "number" && width > 0) {
        return width;
      }
    }
  }

  return null;
};

// The width the column is drawn at: its <col> in the table's node view.
const getDrawnWidth = (
  editor: Editor,
  rect: TableRect,
  column: number,
): null | number => {
  const wrapper = editor.view.nodeDOM(rect.tableStart - 1);
  const col =
    wrapper instanceof HTMLElement
      ? wrapper.querySelectorAll(":scope > table > colgroup > col")[column]
      : undefined;
  const width = col?.getBoundingClientRect().width ?? 0;

  return width > 0 ? Math.round(width) : null;
};

// The column the selection starts in and its width: the stored one, else
// the one it is drawn at, else the narrowest. null outside a table.
const getColumnWidth = (editor: Editor): ColumnWidth | null => {
  if (!isInTable(editor.state)) {
    return null;
  }

  const rect = selectedRect(editor.state);
  const column = rect.left;

  return {
    column,
    width:
      getStoredWidth(rect, column) ??
      getDrawnWidth(editor, rect, column) ??
      TABLE_COLUMN_WIDTH.MIN,
  };
};

// Writes the width into every cell over the column, at the column's place
// in the cell's colwidth, as prosemirror-tables' own resize does: a cell
// spanning other columns keeps their widths (0 for none), so every cell of
// a column holds the same width and fixTables has nothing to change.
const setColumnWidth = (
  editor: Editor,
  column: number,
  width: number,
): boolean => {
  const rect = selectedRect(editor.state);
  const { map, table, tableStart } = rect;
  const { tr } = editor.state;

  for (let row = 0; row < map.height; row += 1) {
    const index = row * map.width + column;
    const position = map.map[index];
    const cell = position === undefined ? null : table.nodeAt(position);

    // A cell spanning rows is written once, in its first row.
    if (
      position === undefined ||
      cell === null ||
      (row > 0 && map.map[index - map.width] === position)
    ) {
      continue;
    }

    const colspan = Number(cell.attrs["colspan"]);
    const stored: unknown = cell.attrs["colwidth"];
    const widths = Array.isArray(stored)
      ? stored.map(Number)
      : Array.from({ length: colspan }, () => 0);

    widths[column - map.colCount(position)] = width;
    tr.setNodeMarkup(tableStart + position, undefined, {
      ...cell.attrs,
      colwidth: widths,
    });
  }

  editor.view.dispatch(tr);

  return true;
};

// Whether "Wider column" (step > 0) or "Narrower column" (step < 0) would
// change the column under the selection: not past the widest or the
// narrowest width.
const canResizeColumn = (editor: Editor, step: number): boolean => {
  const current = getColumnWidth(editor);

  if (current === null) {
    return false;
  }

  return step > 0
    ? current.width < TABLE_COLUMN_WIDTH.MAX
    : current.width > TABLE_COLUMN_WIDTH.MIN;
};

// Makes the column under the selection wider or narrower by the step, kept
// between TABLE_COLUMN_WIDTH.MIN and MAX: the keyboard's way to resize a
// column, which prosemirror-tables lets only a pointer drag.
const resizeColumn = (editor: Editor, step: number): boolean => {
  const current = getColumnWidth(editor);

  if (current === null || !canResizeColumn(editor, step)) {
    return false;
  }

  const width = Math.min(
    Math.max(current.width + step, TABLE_COLUMN_WIDTH.MIN),
    TABLE_COLUMN_WIDTH.MAX,
  );

  return setColumnWidth(editor, current.column, width);
};

// Whether any cell of the table under the selection has a width.
const hasColumnWidths = (editor: Editor): boolean => {
  if (!isInTable(editor.state)) {
    return false;
  }

  let hasWidths = false;

  // Rows are walked into, cells are not: their paragraphs hold no width.
  selectedRect(editor.state).table.descendants((node) => {
    if (node.type.name === TABLE_ROW) {
      return true;
    }

    if (Array.isArray(node.attrs["colwidth"])) {
      hasWidths = true;
    }

    return false;
  });

  return hasWidths;
};

// "Reset column widths": every cell of the table loses its width, and the
// columns share the text column again.
const resetColumnWidths = (editor: Editor): boolean => {
  if (!hasColumnWidths(editor)) {
    return false;
  }

  const { table, tableStart } = selectedRect(editor.state);
  const { tr } = editor.state;

  table.descendants((node, position) => {
    if (node.type.name === TABLE_ROW) {
      return true;
    }

    if (Array.isArray(node.attrs["colwidth"])) {
      tr.setNodeMarkup(tableStart + position, undefined, {
        ...node.attrs,
        colwidth: null,
      });
    }

    return false;
  });

  editor.view.dispatch(tr);

  return true;
};

export { canResizeColumn, hasColumnWidths, resetColumnWidths, resizeColumn };
