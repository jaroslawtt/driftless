// The sweeper of attachments (ADR-0022, decision 6): one run an hour; an
// attachment nothing refers to goes after seven days (they cover the lag of a
// room's write and Undo), a file with no row and a temporary file after one
// day (an upload takes seconds, so a day is never a file still being
// written). BATCH_SIZE is documents per step of pass 1 and files per query of
// pass 2.
const DAY = 86_400_000;

const AttachmentSweepRule = {
  INTERVAL: 3_600_000,
  BATCH_SIZE: 100,
  UNREFERENCED_AFTER: 7 * DAY,
  ORPHAN_AFTER: DAY,
} as const;

export { AttachmentSweepRule };
