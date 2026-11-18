// Limits of the document export (ADR-0025, decisions 6 and 7).
const ExportLimit = {
  // Downloads and checks of one document per user a minute.
  DOCUMENT_PER_MINUTE: 60,
  // Set exports per user an hour.
  SET_PER_HOUR: 10,
  // Set exports running at once: per user and per process.
  SET_PER_USER: 1,
  SET_PER_PROCESS: 4,
  // The constant `Retry-After` of a busy process, in seconds.
  BUSY_RETRY_AFTER_SECONDS: 30,
  // Documents read per batch.
  BATCH_SIZE: 20,
  // fflate writes no zip64: the archive stops short of 65 535 entries and
  // 4 GiB, leaving room for the central directory.
  ZIP_ENTRIES_MAX: 65_000,
  ZIP_BYTES_MAX: 4000 * 1024 * 1024,
  // Lines "Not included ..." the report names before "and N more".
  REPORT_NOT_INCLUDED_MAX: 1000,
} as const;

export { ExportLimit };
