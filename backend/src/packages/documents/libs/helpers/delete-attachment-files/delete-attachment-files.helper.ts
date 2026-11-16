import { toSafeLogEntry } from "~/libs/helpers/helpers";

// Removes the files of purged documents after the commit (ADR-0022,
// decision 6). A failure is logged by name only and never reaches the caller:
// the rows are already gone, and the sweeper's pass over files with no row
// takes what is left.
const deleteAttachmentFiles = async (
  deleteFile: (key: string) => Promise<void>,
  keys: readonly string[],
): Promise<void> => {
  for (const key of keys) {
    try {
      await deleteFile(key);
    } catch (error: unknown) {
      console.error(
        "Deleting an attachment file failed",
        toSafeLogEntry(error),
      );
    }
  }
};

export { deleteAttachmentFiles };
