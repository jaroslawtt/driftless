// Client components import this barrel (the notification centre), so it
// holds only server actions, which reach the browser as references, and
// types. The unread count is not an action: it is polled through the route
// handler `app/api/notifications/unread-count` (ADR-0021, decision 1).
export {
  notificationPreferencesGetAction,
  notificationPreferencesUpdateAction,
  notificationReadAction,
  notificationsListAction,
  notificationsReadAllAction,
} from "./libs/actions/actions";
export {
  type NotificationsActionResult,
  type NotificationsFailure,
} from "./libs/types/types";
