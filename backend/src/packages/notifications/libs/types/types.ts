import { type notificationModel } from "../../notification.model";

type NotificationRow = typeof notificationModel.$inferSelect;

// A row of the list with what the read joins in: the actor's name and the
// title or name of the document or space, only for an allowed item.
type NotificationListRow = {
  actor: null | { fullName: string; id: string };
  // The last row's `last_at` with microseconds, `_` and its id.
  cursor: string;
  document: null | { id: string; title: string };
  row: NotificationRow;
  space: null | { id: string; name: string };
};

export { type NotificationDraft } from "./notification-draft.type";
export { type NotificationListRow, type NotificationRow };
