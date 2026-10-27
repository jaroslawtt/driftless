// MAX_UPDATES: past this many updates after the base, the base and the
// updates are merged into one base, in the same transaction. CREATE_DELAY:
// how long an unconfirmed change waits for the room's ack before the page
// makes its record; online the ack usually comes first, and the whole
// Y.Doc is not encoded and written for every change (ADR-0014, «Уточнение
// 2026-10-27»).
const LocalCopyRule = {
  MAX_UPDATES: 100,
  CREATE_DELAY: 1000,
} as const;

export { LocalCopyRule };
