import Link from "next/link";
import { type FC, type MouseEvent } from "react";
import { type NotificationView } from "../../types/types";
import { cn, getRelativeTimeLabel } from "~/libs/helpers/helpers";

type Properties = {
  view: NotificationView;
  now: Date;
  // Called when the row is clicked. The handler decides whether the link
  // goes on (a click with a modifier does) or opens the target itself.
  onOpen: (
    view: NotificationView,
    event: MouseEvent<HTMLAnchorElement>,
  ) => void;
};

// One row of the notification list: a link to the document or the space the
// notification is about (ids only, ADR-0021, decision 7). Unread rows have a
// dot and a hidden "Unread" for a screen reader.
const NotificationItem: FC<Properties> = ({ view, now, onOpen }) => {
  return (
    <li>
      <Link
        href={view.href}
        onClick={(event) => {
          onOpen(view, event);
        }}
        className="flex items-start gap-2.5 px-3 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-foreground-600 focus-visible:ring-inset"
      >
        <span
          aria-hidden="true"
          className={cn(
            "mt-[7px] size-2 shrink-0 rounded-full",
            view.isUnread ? "bg-primary" : "bg-transparent",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn(
              "text-[13px] leading-snug",
              view.isUnread
                ? "font-medium text-foreground"
                : "text-foreground-600",
            )}
          >
            {view.isUnread ? <span className="sr-only">Unread: </span> : null}
            {view.text}
          </span>
          {view.detail === null ? null : (
            <span className="truncate text-xs text-foreground-600">
              {view.detail}
            </span>
          )}
          <span className="text-xs text-foreground-600">
            {getRelativeTimeLabel(view.lastAt, now)}
          </span>
        </span>
      </Link>
    </li>
  );
};

export { NotificationItem };
