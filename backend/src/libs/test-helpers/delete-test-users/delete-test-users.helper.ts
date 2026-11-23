import { inArray } from "drizzle-orm";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { database } from "~/libs/packages/database/database";
import { notificationProducer } from "~/packages/notifications/notifications";
import { userModel } from "~/packages/users/user.model";

// SQLSTATE of "deadlock detected": Postgres cancelled this statement to break
// a lock cycle, and running it again is safe.
const DEADLOCK_CODE = "40P01";
// The first try and three repeats.
const MAX_ATTEMPTS = 4;

// The one way a backend test deletes the users it made. driftless_test is
// shared by every worktree, and a delete cascades into many tables, so it can
// meet a write that something else still has in flight. Two defences:
// - it first waits for the notification writes the test itself started
//   (`notifyDetached` is not awaited by the request that triggers it);
// - a delete Postgres cancels as a deadlock victim is repeated, three times
//   at most; any other error is thrown at once.
const deleteTestUsers = async (
  ids: readonly string[],
  options: { settled?: () => Promise<void> } = {},
): Promise<void> => {
  if (ids.length === 0) {
    return;
  }

  const settled = options.settled ?? (() => notificationProducer.settled());

  await settled();

  for (let attempt = 1; ; attempt++) {
    try {
      await database.client
        .delete(userModel)
        .where(inArray(userModel.id, [...ids]));

      return;
    } catch (error) {
      if (
        toSafeLogEntry(error).code !== DEADLOCK_CODE ||
        attempt >= MAX_ATTEMPTS
      ) {
        throw error;
      }
    }
  }
};

const deleteTestUsersByEmail = async (
  emails: readonly string[],
  options: { settled?: () => Promise<void> } = {},
): Promise<void> => {
  if (emails.length === 0) {
    return;
  }

  const rows = await database.client
    .select({ id: userModel.id })
    .from(userModel)
    .where(inArray(userModel.email, [...emails]));

  await deleteTestUsers(
    rows.map((row) => row.id),
    options,
  );
};

export { deleteTestUsers, deleteTestUsersByEmail };
