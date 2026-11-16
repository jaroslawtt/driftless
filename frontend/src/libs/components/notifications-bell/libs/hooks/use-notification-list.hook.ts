"use client";
import {
  type NotificationDto,
  type NotificationListResponseDto,
} from "@shared/index";
import { useCallback, useEffect, useRef, useState } from "react";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  notificationReadAction,
  notificationsListAction,
  notificationsReadAllAction,
  type NotificationsActionResult,
} from "~/packages/notifications/notifications";

type ListState =
  | { status: "error"; message: string }
  | { status: "loading" }
  | {
      status: "ready";
      items: NotificationDto[];
      nextCursor: null | string;
      // The unread count of the answer the list was last built from.
      unreadCount: number;
      // The moment of that answer, for the relative times.
      now: Date;
    };

// A line the user is told: a refusal as an alert, a success as a polite
// status. `id` changes with each so a repeated one is read out again.
type Notice = { id: number; kind: "error" | "status"; text: string };

type UseNotificationList = {
  state: ListState;
  isBusy: boolean;
  isLoadingOlder: boolean;
  notice: Notice | null;
  reload: () => void;
  loadOlder: () => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  // A click on a row: marks an unread one read (`id`; null for a read row),
  // reads the list again, and only then calls `go`, which opens its target.
  // `go` is called whatever happened: a refused mark must not keep the user
  // from the document.
  open: (id: null | string, go: () => void) => void;
};

type Options = {
  // Called with the unread count of every answer of the list.
  onCount: (unreadCount: number) => void;
};

// The popover's list (ADR-0021, decision 1: read when the popover opens, at
// "Load older" and after a mark). Mounted only while the popover is open.
// What the user sees comes only from the server's answers: a mark is shown
// when the list read after it says so, and the count with it. One write at
// a time. An answer that returns after the popover closed (or the user
// clicked a link and the page changed) is dropped: `epoch` is raised by the
// mount's cleanup, as in the comments panel.
const useNotificationList = ({ onCount }: Options): UseNotificationList => {
  const [state, setState] = useState<ListState>({ status: "loading" });
  const [isBusy, setIsBusy] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const epoch = useRef(0);
  const isBusyRef = useRef(false);
  const isLoadingOlderRef = useRef(false);
  const noticeCount = useRef(0);
  const onCountRef = useRef(onCount);

  useEffect(() => {
    onCountRef.current = onCount;
  }, [onCount]);

  const say = useCallback((kind: Notice["kind"], text: string): void => {
    noticeCount.current += 1;
    setNotice({ id: noticeCount.current, kind, text });
  }, []);

  // Puts a first page's answer into the list; false when it is dropped (the
  // popover closed meanwhile) or refused (the refusal is already shown).
  const applyFirstPage = useCallback(
    (
      result: NotificationsActionResult<NotificationListResponseDto>,
      current: number,
      isInitial: boolean,
    ): boolean => {
      if (current !== epoch.current) {
        return false;
      }

      if (result.status === "error") {
        if (isInitial) {
          setState({ status: "error", message: result.message });
        } else {
          say("error", result.message);
        }

        return false;
      }

      setState({
        status: "ready",
        items: result.data.items,
        nextCursor: result.data.nextCursor,
        unreadCount: result.data.unreadCount,
        now: new Date(),
      });
      onCountRef.current(result.data.unreadCount);

      return true;
    },
    [say],
  );

  // Reads the first page again and replaces the list with it.
  const readFirstPage = useCallback(
    (isInitial: boolean): Promise<boolean> => {
      const current = epoch.current;

      return notificationsListAction().then((result) =>
        applyFirstPage(result, current, isInitial),
      );
    },
    [applyFirstPage],
  );

  useEffect(() => {
    epoch.current += 1;

    const current = epoch.current;

    void notificationsListAction()
      .then((result) => {
        applyFirstPage(result, current, true);
      })
      .catch(() => {
        // A rejected action is an error like a refused one.
        if (current === epoch.current) {
          setState({ status: "error", message: GENERIC_ERROR_MESSAGE });
        }
      });

    return (): void => {
      epoch.current += 1;
    };
  }, [applyFirstPage]);

  const reload = useCallback((): void => {
    setState({ status: "loading" });
    void readFirstPage(true);
  }, [readFirstPage]);

  const loadOlder = useCallback((): void => {
    if (
      state.status !== "ready" ||
      state.nextCursor === null ||
      isLoadingOlderRef.current
    ) {
      return;
    }

    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);

    const current = epoch.current;
    const { nextCursor } = state;

    void notificationsListAction(nextCursor)
      .catch(
        (): NotificationsActionResult<NotificationListResponseDto> => ({
          status: "error",
          reason: "error",
          message: GENERIC_ERROR_MESSAGE,
        }),
      )
      .then((result) => {
        if (current !== epoch.current) {
          return;
        }

        isLoadingOlderRef.current = false;
        setIsLoadingOlder(false);

        if (result.status === "error") {
          say("error", result.message);

          return;
        }

        setState((previous) => {
          if (previous.status !== "ready") {
            return previous;
          }

          const known = new Set(previous.items.map(({ id }) => id));

          return {
            ...previous,
            items: [
              ...previous.items,
              ...result.data.items.filter(({ id }) => !known.has(id)),
            ],
            nextCursor: result.data.nextCursor,
            unreadCount: result.data.unreadCount,
          };
        });
        onCountRef.current(result.data.unreadCount);
      });
  }, [say, state]);

  // A write is one request at a time. When the server accepted it (or says
  // the notification is gone), the list is read again and that answer is
  // what the user sees; a refusal changes nothing and is shown.
  const write = useCallback(
    (
      send: () => Promise<NotificationsActionResult<null>>,
      done: string,
    ): void => {
      if (isBusyRef.current) {
        return;
      }

      isBusyRef.current = true;
      setIsBusy(true);

      const current = epoch.current;

      void send()
        .then(async (result) => {
          if (current !== epoch.current) {
            return;
          }

          if (result.status === "error" && result.reason !== "not-found") {
            say("error", result.message);

            return;
          }

          if (await readFirstPage(false)) {
            say(
              "status",
              result.status === "success"
                ? done
                : "That notification is no longer available",
            );
          }
        })
        .catch(() => {
          if (current === epoch.current) {
            say("error", GENERIC_ERROR_MESSAGE);
          }
        })
        .finally(() => {
          if (current === epoch.current) {
            isBusyRef.current = false;
            setIsBusy(false);
          }
        });
    },
    [readFirstPage, say],
  );

  const markRead = useCallback(
    (id: string): void => {
      write(() => notificationReadAction(id), "Notification marked as read");
    },
    [write],
  );

  const markAllRead = useCallback((): void => {
    write(
      () => notificationsReadAllAction(),
      "All notifications marked as read",
    );
  }, [write]);

  // The click on a row that leads away. The navigation comes after the
  // answers, never beside them: Next queues a server action and a
  // navigation, and a list read dispatched while the navigation waits would
  // hold it (found in the browser: the page stayed put).
  const open = useCallback(
    (id: null | string, go: () => void): void => {
      if (id === null || isBusyRef.current) {
        go();

        return;
      }

      isBusyRef.current = true;
      setIsBusy(true);

      const current = epoch.current;

      void notificationReadAction(id)
        .then(async (result) => {
          if (
            current === epoch.current &&
            (result.status === "success" || result.reason === "not-found")
          ) {
            await readFirstPage(false);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (current === epoch.current) {
            isBusyRef.current = false;
            setIsBusy(false);
          }

          go();
        });
    },
    [readFirstPage],
  );

  return {
    state,
    isBusy,
    isLoadingOlder,
    notice,
    reload,
    loadOlder,
    markRead,
    markAllRead,
    open,
  };
};

export { type Notice, useNotificationList };
