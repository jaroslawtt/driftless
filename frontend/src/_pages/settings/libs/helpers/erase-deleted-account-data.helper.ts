import { settleWithin } from "~/libs/helpers/helpers";
import {
  deleteLastUser,
  deleteLocalCopiesOfUser,
  isLocalCopyStorageAvailable,
} from "~/libs/packages/local-copies/local-copies";
import { eraseOfflineSession } from "~/libs/packages/offline-snapshots/offline-snapshots";

// Each step waits at most this long: an IndexedDB that never answers must
// not keep the page on a deleted account.
const ERASE_TIMEOUT = 1500;

/**
 * Erases what this browser holds of a deleted account (ADR-0024, decision
 * 12), only after the server said it is gone: the user's local copies
 * (ADR-0014; their pages in every tab are told `signed-out` and stop), the
 * offline snapshots, the session marker and the user's flags (ADR-0023, as
 * Sign out erases them) and `meta.lastUser` when it names the user, all at
 * once. Answers whether the local copies and the entry went; the snapshots
 * hold nothing unsent, so they decide nothing. Without IndexedDB there is
 * nothing to erase.
 */
const eraseDeletedAccountData = async (userId: string): Promise<boolean> => {
  if (!isLocalCopyStorageAvailable()) {
    return true;
  }

  const [isCopiesDeleted, , isLastUserDeleted] = await Promise.all([
    settleWithin(deleteLocalCopiesOfUser(userId), ERASE_TIMEOUT),
    settleWithin(eraseOfflineSession(userId), ERASE_TIMEOUT),
    settleWithin(deleteLastUser(userId), ERASE_TIMEOUT),
  ]);

  return isCopiesDeleted === true && isLastUserDeleted === true;
};

export { eraseDeletedAccountData };
