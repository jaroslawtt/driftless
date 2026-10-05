import { DocumentValidationRule } from "@shared/index";

// Column widths of a document table, in pixels (ticket rich-text/05).
const TABLE_COLUMN_WIDTH = {
  // The narrowest a column gets: a column without a width starts here, and
  // neither a drag nor "Narrower column" goes below it. Three columns of a
  // new table fill the 640px text column; past eight the table scrolls
  // inside its wrapper.
  MIN: 80,
  // The widest the documents API stores.
  MAX: DocumentValidationRule.TABLE_COLUMN_WIDTH_MAX,
  // One "Wider column" or "Narrower column" from the Table menu: the
  // keyboard's way to resize, where a drag needs a pointer.
  STEP: 40,
} as const;

export { TABLE_COLUMN_WIDTH };
