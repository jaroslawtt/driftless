// MAX_UPDATES: past this many updates after the base, the base and the
// updates are merged into one base, in the same transaction. CREATE_DELAY:
// how long an unconfirmed change waits for the room's ack before the page
// makes its record; online the ack usually comes first, and the whole
// Y.Doc is not encoded and written for every change (ADR-0014, «Уточнение
// 2026-10-27»). READ_TIMEOUT: how long a page waits for its reads of the
// store (the editor's, the 404 page's, the Documents screen's mark) before
// it goes on without them, so an IndexedDB that never answers blocks
// nothing.
const LocalCopyRule = {
  MAX_UPDATES: 100,
  CREATE_DELAY: 1000,
  READ_TIMEOUT: 1500,
} as const;

export { LocalCopyRule };
