// What the report file starts with, so a person who opens it knows why it
// exists.
const EXPORT_REPORT_HEADING = "These files could not be exported:";

// One line of the report for a document or a file the archive limit left out
// (ADR-0025, decision 6).
const EXPORT_NOT_INCLUDED_PREFIX =
  "Not included (the archive limit of 4 GB or 65,000 files was reached): ";

export { EXPORT_NOT_INCLUDED_PREFIX, EXPORT_REPORT_HEADING };
