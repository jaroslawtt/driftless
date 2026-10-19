import { DOCUMENT_TRASH_RETENTION_DAYS } from "@shared/index";

const DAY = 24 * 60 * 60 * 1000;

// In how many UTC calendar days the purge deletes a document in Trash
// (ADR-0011, decision 7): DOCUMENT_TRASH_RETENTION_DAYS after `trashedAt`,
// 0 on that date. A deadline already past (the purge runs hourly, so it
// may come up to an hour late) is 0 as well, never negative. Days are UTC,
// like every date the lists and the editor draw on the server: the Trash
// list's "Deleted forever in N days" and the editor's "deleted forever on
// <date>" both come from this number, so they name the same day.
const getTrashPurgeDays = (trashedAt: string, now: Date): number => {
  const purgeAt =
    new Date(trashedAt).getTime() + DOCUMENT_TRASH_RETENTION_DAYS * DAY;

  return Math.max(
    0,
    Math.floor(purgeAt / DAY) - Math.floor(now.getTime() / DAY),
  );
};

export { getTrashPurgeDays };
