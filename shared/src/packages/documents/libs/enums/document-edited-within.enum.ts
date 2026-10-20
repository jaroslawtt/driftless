// The `edited` filter of GET /documents (ADR-0012, decision 1): the
// documents last edited on the current UTC date (`today`), on it or the six
// dates before it (`7d`), or on it or the 29 dates before it (`30d`). Days
// are UTC calendar days, as the "Edited … ago" labels count them.
const DocumentEditedWithin = {
  TODAY: "today",
  LAST_7_DAYS: "7d",
  LAST_30_DAYS: "30d",
} as const;

export { DocumentEditedWithin };
