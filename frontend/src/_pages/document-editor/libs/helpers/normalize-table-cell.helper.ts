import { DocumentValidationRule } from "@shared/index";

// A colspan or rowspan the documents API accepts: a whole number from 1 to
// TABLE_CELL_SPAN_MAX. A larger one is the largest; anything else (0, a
// negative number, a fraction, NaN, a string) is 1, the default.
const normalizeTableSpan = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return 1;
  }

  return Math.min(value, DocumentValidationRule.TABLE_CELL_SPAN_MAX);
};

// A column width the documents API accepts: a whole number of pixels up to
// TABLE_COLUMN_WIDTH_MAX, or 0 for a column without a width. A fractional
// width (a drag can end between pixels) is rounded, a wider one is the
// widest, and anything that is not a positive number is 0.
const normalizeColumnWidth = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.min(
    Math.max(Math.round(value), 1),
    DocumentValidationRule.TABLE_COLUMN_WIDTH_MAX,
  );
};

// A cell's colwidth as the documents API accepts it: null, or one width per
// column the cell spans (ADR-0009, decision 3). Extra widths are dropped,
// missing ones are 0 (no width), and an array left with no width at all is
// null, as prosemirror-tables itself writes it.
const normalizeColumnWidths = (
  value: unknown,
  colspan: number,
): null | number[] => {
  if (!Array.isArray(value)) {
    return null;
  }

  const widths = Array.from({ length: colspan }, (_, index) => {
    return normalizeColumnWidth(value[index]);
  });

  return widths.some((width) => width > 0) ? widths : null;
};

export { normalizeColumnWidths, normalizeTableSpan };
