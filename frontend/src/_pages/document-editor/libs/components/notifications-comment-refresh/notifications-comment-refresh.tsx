"use client";
import { type FC, useEffect } from "react";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { requestNotificationRefresh } from "~/libs/packages/notification-refresh/notification-refresh";

// The editor's part of the notification centre (ADR-0021, decision 1; ticket
// notifications/05): the room's `COMMENTS` message, and every sync, asks the
// sidebar's bell for an out-of-turn read of the unread count (a reply or a
// mention may have just made a notification), through `subscribeToComments`
// and no transport of its own. The bell coalesces the requests under its 5 s
// limit. Draws nothing.
const NotificationsCommentRefresh: FC = () => {
  const { subscribeToComments } = useDocumentSave();

  useEffect(() => {
    return subscribeToComments(() => {
      requestNotificationRefresh();
    });
  }, [subscribeToComments]);

  return null;
};

export { NotificationsCommentRefresh };
