// The purge of documents past their days in Trash (ADR-0011, decision 7):
// one run an hour, so a document lives in Trash from
// DOCUMENT_TRASH_RETENTION_DAYS to that and an hour; one DELETE takes at
// most BATCH_SIZE rows, so no statement holds a long lock.
const TrashPurgeRule = {
  INTERVAL: 3_600_000,
  BATCH_SIZE: 100,
} as const;

export { TrashPurgeRule };
