"use client";
import { useRouter } from "next/navigation";
import {
  type FC,
  type MouseEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { getNotificationView } from "../../helpers/helpers";
import { useNotificationList } from "../../hooks/hooks";
import { type NotificationView } from "../../types/types";
import { NotificationItem } from "../notification-item/notification-item";
import { NotificationSettings } from "../notification-settings/notification-settings";
import { Icon } from "~/libs/components/icon/icon";
import { Button, Skeleton } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  // The id of the heading: the popover is named by it.
  headingId: string;
  // The unread count of every answer of the list, for the bell.
  onCount: (unreadCount: number) => void;
  // A row opened its target: the popover is done.
  onNavigate: () => void;
};

// The content of the bell's popover: the list of notifications, or the
// settings (the header's gear and its back button switch between them).
// Mounted only while the popover is open, so each opening reads the list
// again and a closed popover holds nothing (ADR-0021, decision 1).
const NotificationsPanel: FC<Properties> = ({
  headingId,
  onCount,
  onNavigate,
}) => {
  const router = useRouter();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const headingReference = useRef<HTMLHeadingElement>(null);
  const list = useNotificationList({ onCount });

  const showView = (isSettings: boolean): void => {
    setIsSettingsOpen(isSettings);
    // The heading stays the same element: focus goes to it, so the new view
    // is read from its start.
    headingReference.current?.focus();
  };

  const unreadCount =
    list.state.status === "ready" ? list.state.unreadCount : 0;
  const isMarkAllDisabled = list.isBusy || unreadCount === 0;

  return (
    <>
      <div className="flex items-center gap-1 border-b border-border px-3 py-2">
        {isSettingsOpen ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to notifications"
            onClick={() => {
              showView(false);
            }}
          >
            <Icon name="chevronLeft" className="size-4" />
          </Button>
        ) : null}
        <h2
          id={headingId}
          ref={headingReference}
          tabIndex={-1}
          className="flex-1 text-[13.5px] font-semibold outline-none"
        >
          {isSettingsOpen ? "Notification settings" : "Notifications"}
        </h2>
        {isSettingsOpen ? null : (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Notification settings"
            onClick={() => {
              showView(true);
            }}
          >
            <Icon name="settings" className="size-4" />
          </Button>
        )}
      </div>
      {/* One height for every state of both views (loading, error, empty, the
          list, the settings): the popover opens from the bell upwards, and a
          body that grew when the list arrived made it jump. */}
      <div className="flex h-[min(400px,calc(100dvh-9rem))] flex-col">
        {isSettingsOpen ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <NotificationSettings />
          </div>
        ) : (
          <NotificationList
            list={list}
            isMarkAllDisabled={isMarkAllDisabled}
            onOpen={(view, event) => {
              if (isModifiedClick(event)) {
                // The browser opens the target elsewhere; this popover stays.
                if (view.isUnread) {
                  list.markRead(view.id);
                }

                return;
              }

              event.preventDefault();
              list.open(view.isUnread ? view.id : null, () => {
                onNavigate();
                router.push(view.href);
              });
            }}
          />
        )}
      </div>
      <p role="status" className="sr-only">
        {list.notice?.kind === "status" ? (
          <span key={list.notice.id}>{list.notice.text}</span>
        ) : null}
      </p>
    </>
  );
};

// Placeholder rows shaped like a notification while the first page loads.
const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

type ListProperties = {
  list: ReturnType<typeof useNotificationList>;
  isMarkAllDisabled: boolean;
  onOpen: (
    view: NotificationView,
    event: MouseEvent<HTMLAnchorElement>,
  ) => void;
};

const isModifiedClick = (event: MouseEvent): boolean => {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
};

const NotificationList: FC<ListProperties> = ({
  list,
  isMarkAllDisabled,
  onOpen,
}) => {
  const { state } = list;
  let content: ReactNode;

  if (state.status === "loading") {
    content = (
      <>
        <ul aria-hidden="true" className="py-1">
          {SKELETON_ROWS.map((row) => (
            <li key={row} className="flex items-start gap-2.5 px-3 py-2.5">
              <Skeleton className="mt-[7px] size-2 shrink-0 rounded-full" />
              <span className="flex flex-1 flex-col gap-1.5 pt-0.5">
                <Skeleton
                  className={cn("h-3", row % 2 === 0 ? "w-4/5" : "w-3/5")}
                />
                <Skeleton className="h-2.5 w-1/4" />
              </span>
            </li>
          ))}
        </ul>
        <p role="status" className="sr-only">
          Loading notifications…
        </p>
      </>
    );
  } else if (state.status === "error") {
    content = (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <p role="alert" className="text-[13px] text-destructive">
          {state.message}
        </p>
        <Button variant="outline" size="sm" onClick={list.reload}>
          Try again
        </Button>
      </div>
    );
  } else {
    const views = state.items
      .map((item) => getNotificationView(item))
      .filter((view): view is NotificationView => view !== null);

    content = (
      <>
        {list.notice?.kind === "error" ? (
          <p
            key={list.notice.id}
            role="alert"
            className="px-3 pt-2 text-[13px] text-destructive"
          >
            {list.notice.text}
          </p>
        ) : null}
        {views.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
            <p className="text-[13px] font-medium">No notifications yet</p>
            <p className="text-xs text-foreground-600">
              Mentions, replies and access changes show up here.
            </p>
          </div>
        ) : (
          <ul className="py-1">
            {views.map((view) => (
              <NotificationItem
                key={view.id}
                view={view}
                now={state.now}
                onOpen={onOpen}
              />
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <>
      <div
        aria-busy={state.status === "loading"}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {content}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-2">
        {state.status !== "ready" || state.nextCursor === null ? (
          <span />
        ) : (
          <Button
            variant="ghost"
            size="sm"
            aria-disabled={list.isLoadingOlder}
            onClick={list.loadOlder}
          >
            {list.isLoadingOlder ? "Loading…" : "Load older"}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          aria-disabled={isMarkAllDisabled}
          onClick={() => {
            if (!isMarkAllDisabled) {
              list.markAllRead();
            }
          }}
        >
          Mark all as read
        </Button>
      </div>
    </>
  );
};

export { NotificationsPanel };
