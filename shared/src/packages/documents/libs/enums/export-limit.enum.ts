// Limits of the single-document export (ADR-0025, decision 7).
const ExportLimit = {
  // Downloads and checks per user a minute.
  DOCUMENT_PER_MINUTE: 60,
} as const;

export { ExportLimit };
