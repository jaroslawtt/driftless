// Days a document stays in Trash before it is deleted forever (ADR-0011,
// owner's decision 1 and decision 7). The frontend counts "Deleted forever
// in N days" from it and `trashedAt`.
const DOCUMENT_TRASH_RETENTION_DAYS = 30;

export { DOCUMENT_TRASH_RETENTION_DAYS };
