import { ApiPath, type NotificationsApiPath } from "@shared/index";

type NotificationsRoute =
  (typeof NotificationsApiPath)[keyof typeof NotificationsApiPath];

// The backend's path of a /notifications route (ADR-0021, decision 8): the
// route's own path under ApiPath.NOTIFICATIONS, `:id` replaced by `id`. The
// root route is the bare mount path.
const getNotificationsApiPath = (
  route: NotificationsRoute,
  id = "",
): string => {
  return route === "/"
    ? ApiPath.NOTIFICATIONS
    : `${ApiPath.NOTIFICATIONS}${route.replace(":id", id)}`;
};

export { getNotificationsApiPath };
