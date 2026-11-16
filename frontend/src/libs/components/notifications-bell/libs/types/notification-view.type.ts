// What one notification row draws: a sentence, a second line (a document's
// title, a role, who did it), where it leads and whether it is unread.
type NotificationView = {
  id: string;
  text: string;
  detail: null | string;
  href: string;
  isUnread: boolean;
  lastAt: string;
};

export { type NotificationView };
