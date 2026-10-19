import { getDateLabel, getTrashPurgeDays } from "~/libs/helpers/helpers";

const DAY = 24 * 60 * 60 * 1000;

// The date a document in Trash is deleted forever (ADR-0011, decision 7):
// DOCUMENT_TRASH_RETENTION_DAYS after it was moved there, as a UTC date
// like every date of the editor ("18 Nov", with the year when it is not
// this one). The purge runs hourly, so the deletion comes within the hour
// after that moment; until it does, the date is today's, never a day
// already gone. The day is getTrashPurgeDays', the one the Trash list
// counts to ("Deleted forever in N days").
const getTrashDeletionLabel = (trashedAt: string, now: Date): string => {
  return getDateLabel(
    new Date(now.getTime() + getTrashPurgeDays(trashedAt, now) * DAY),
    now,
  );
};

export { getTrashDeletionLabel };
