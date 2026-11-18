// The `scope` of GET /documents/export (ADR-0025, decision 8): which set of
// documents one zip holds.
const DocumentExportScope = {
  SELECTION: "selection",
  SPACE: "space",
  ACCOUNT: "account",
} as const;

export { DocumentExportScope };
