// Relative to ApiPath.NOTIFICATIONS.
const NotificationsApiPath = {
  ROOT: "/",
  UNREAD_COUNT: "/unread-count",
  READ_ALL: "/read-all",
  PREFERENCES: "/preferences",
  $ID_READ: "/:id/read",
} as const;

export { NotificationsApiPath };
