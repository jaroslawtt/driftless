const MIB = 1024 * 1024;

// ADR-0025, decisions 14 and 15 and the spec's "Limits before parsing". The
// dialog checks the sizes of the chosen files before it reads them; the
// archive reader checks the rest from the zip's catalogue, before it unpacks.
const ImportLimit = {
  ARCHIVE_ENTRIES_MAX: 500,
  ARCHIVE_RATIO_MAX: 100,
  ARCHIVE_UNPACKED_MAX_BYTES: 250 * MIB,
  // Above this size the ratio is also checked for the entry alone, so one
  // honest large entry cannot hide a bomb among small ones.
  ARCHIVE_ENTRY_RATIO_FROM_BYTES: MIB,
  DOCUMENT_FILE_MAX_BYTES: 5 * MIB,
  DOCUMENTS_MAX: 100,
  DOCX_MAX_BYTES: 25 * MIB,
  // The DOCX parts read to tell what the import loses.
  DOCX_PART_MAX_BYTES: 64 * MIB,
  ZIP_MAX_BYTES: 200 * MIB,
} as const;

export { ImportLimit };
