"use client";
import { useRouter } from "next/navigation";
import { type FC, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../icon/icon";
import { NotificationsPanel } from "./libs/components/components";
import { UNREAD_BADGE_MAX } from "./libs/constants/constants";
import {
  createUnreadCountPoller,
  readUnreadCount,
  type UnreadCountPoller,
} from "./libs/helpers/helpers";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext } from "~/libs/helpers/helpers";
import { listenForLocalCopyChanges } from "~/libs/packages/local-copies/local-copies";
import { listenForNotificationRefresh } from "~/libs/packages/notification-refresh/notification-refresh";

type Properties = {
  // The signed-in user: Sign out of this user, here or in another tab, ends
  // the poll and removes the bell (ADR-0014, decision 7; ADR-0021).
  userId: string;
};

// The notification centre's bell, next to the user menu in the sidebar
// footer (ADR-0021; ticket notifications/05). It shows the unread count
// (hidden at 0, "99+" past 99), polled through the route handler
// `/api/notifications/unread-count` every 30 s on a visible tab, when the tab
// or the window comes back, when the popover opens and when an open document's
// room announces a comment (`requestNotificationRefresh`), never more often
// than every 5 s. The popover holds the list and the settings.
//
// The poll stops, and no answer applies, when the user signs out, when the
// user of the page changes (the sidebar keys it by user) and when the page
// goes away; a 401 sends the page to /session-expired with the current path
// as `next`, as a server action's 401 would.
const NotificationsBell: FC<Properties> = ({ userId }) => {
  const router = useRouter();
  const headingId = useId();
  const [unreadCount, setUnreadCount] = useState<null | number>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isSignedOut, setIsSignedOut] = useState(false);
  const pollerReference = useRef<null | UnreadCountPoller>(null);

  useEffect(() => {
    const poller = createUnreadCountPoller({
      read: readUnreadCount,
      onCount: setUnreadCount,
      onUnauthorized: () => {
        setIsOpen(false);
        router.push(
          getPathWithNext(
            AppRoute.SESSION_EXPIRED,
            `${window.location.pathname}${window.location.search}`,
          ),
        );
      },
    });

    pollerReference.current = poller;

    const stopListeningForSignOut = listenForLocalCopyChanges({
      userId,
      onChanged: () => undefined,
      onSignedOut: () => {
        poller.stop();
        setIsOpen(false);
        setIsSignedOut(true);
      },
    });
    const stopListeningForRefresh = listenForNotificationRefresh(
      poller.request,
    );

    poller.start();

    return (): void => {
      pollerReference.current = null;
      stopListeningForRefresh();
      stopListeningForSignOut();
      poller.stop();
    };
  }, [router, userId]);

  if (isSignedOut) {
    return null;
  }

  const hasUnread = unreadCount !== null && unreadCount > 0;
  const label =
    unreadCount === null
      ? "Notifications"
      : `Notifications, ${unreadCount} unread`;

  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);

        if (open) {
          pollerReference.current?.request();
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="relative flex size-[30px] shrink-0 items-center justify-center rounded-lg text-foreground-600 outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-sidebar-accent"
        >
          <Icon name="bell" className="size-4" />
          {hasUnread ? (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground"
            >
              {unreadCount > UNREAD_BADGE_MAX
                ? `${UNREAD_BADGE_MAX}+`
                : unreadCount}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={8}
        aria-labelledby={headingId}
        className="w-[min(360px,calc(100vw-1.5rem))] gap-0 p-0"
      >
        <NotificationsPanel
          headingId={headingId}
          onNavigate={() => {
            setIsOpen(false);
          }}
          onCount={(count) => {
            // The list's count is newer than a poll still out.
            pollerReference.current?.supersede();
            setUnreadCount(count);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

export { NotificationsBell };
