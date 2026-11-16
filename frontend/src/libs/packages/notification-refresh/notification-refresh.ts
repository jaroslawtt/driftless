// A page tells the notification bell "read the unread count now" without the
// two knowing each other (ADR-0021, decision 1: the editor's COMMENTS room
// message makes an out-of-turn read). The bell's poll still coalesces these
// requests under its own 5 s limit, so a burst of notices makes one read.
type Listener = () => void;

const listeners = new Set<Listener>();

// Hears every request until the returned function is called.
const listenForNotificationRefresh = (listener: Listener): (() => void) => {
  listeners.add(listener);

  return (): void => {
    listeners.delete(listener);
  };
};

// Asks every bell on the page for a read. Nothing happens without one.
const requestNotificationRefresh = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

export { listenForNotificationRefresh, requestNotificationRefresh };
