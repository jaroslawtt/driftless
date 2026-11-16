"use client";
import { useRouter } from "next/navigation";
import { type FC, type MouseEvent, useRef, useState } from "react";
import { getNotificationView } from "../../helpers/helpers";
import { useNotificationList } from "../../hooks/hooks";
import { type NotificationView } from "../../types/types";
import { NotificationItem } from "../notification-item/notification-item";
import { NotificationSettings } from "../notification-settings/notification-settings";
import { Icon } from "~/libs/components/icon/icon";
import { Button, Spinner } from "~/libs/components/ui/ui";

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
      {isSettingsOpen ? (
        <NotificationSettings />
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
      <p role="status" className="sr-only">
        {list.notice?.kind === "status" ? (
          <span key={list.notice.id}>{list.notice.text}</span>
        ) : null}
      </p>
    </>
  );
};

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

  if (state.status === "loading") {
    return (
      <div className="flex items-center gap-2 px-3 py-6 text-[13px] text-foreground-600">
        <Spinner />
        Loading notifications…
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex flex-col items-start gap-2 px-3 py-4">
        <p role="alert" className="text-[13px] text-destructive">
          {state.message}
        </p>
        <Button variant="outline" size="sm" onClick={list.reload}>
          Try again
        </Button>
      </div>
    );
  }

  const views = state.items
    .map((item) => getNotificationView(item))
    .filter((view): view is NotificationView => view !== null);

  return (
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
        <div className="flex flex-col gap-1 px-3 py-6">
          <p className="text-[13px] font-medium">No notifications yet</p>
          <p className="text-xs text-foreground-600">
            Mentions, replies and access changes show up here.
          </p>
        </div>
      ) : (
        <ul className="max-h-[420px] overflow-y-auto py-1">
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
      <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
        {state.nextCursor === null ? (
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
