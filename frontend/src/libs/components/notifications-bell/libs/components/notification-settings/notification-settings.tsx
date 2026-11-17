"use client";
import { NOTIFICATION_TYPES } from "@shared/index";
import { type FC, useId } from "react";
import { NOTIFICATION_TYPE_LABELS } from "../../constants/constants";
import { useNotificationPreferences } from "../../hooks/hooks";
import { Button, Skeleton, Switch } from "~/libs/components/ui/ui";

// The notification settings (ADR-0021, decision 9): a switch "In app" for
// each type. The switches show what the backend last answered; one change is
// out at a time and the other switches are `aria-disabled` meanwhile.
const NotificationSettings: FC = () => {
  const { state, pendingType, error, reload, setInApp } =
    useNotificationPreferences();
  const idPrefix = useId();

  if (state.status === "loading") {
    return (
      <div aria-busy="true">
        <ul aria-hidden="true" className="flex flex-col">
          {NOTIFICATION_TYPES.map((type) => (
            <li
              key={type}
              className="flex items-center justify-between gap-3 px-3 py-2.5"
            >
              <span className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-2.5 w-2/3" />
              </span>
              <Skeleton className="h-4 w-14 shrink-0" />
            </li>
          ))}
        </ul>
        <p role="status" className="sr-only">
          Loading settings…
        </p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex flex-col items-start gap-2 px-3 py-4">
        <p role="alert" className="text-[13px] text-destructive">
          {state.message}
        </p>
        <Button variant="outline" size="sm" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }

  const isBusy = pendingType !== null;

  return (
    <div className="flex flex-col">
      {error === null ? null : (
        <p role="alert" className="px-3 pt-2 text-[13px] text-destructive">
          {error}
        </p>
      )}
      <ul className="flex flex-col">
        {NOTIFICATION_TYPES.map((type) => {
          const preference = state.preferences.find(
            (candidate) => candidate.type === type,
          );

          if (preference === undefined) {
            return null;
          }

          const { label, description } = NOTIFICATION_TYPE_LABELS[type];
          const nameId = `${idPrefix}-${type}-name`;
          const inAppId = `${idPrefix}-${type}-in-app`;

          return (
            <li
              key={type}
              className="flex items-center justify-between gap-3 px-3 py-2.5"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span
                  id={nameId}
                  className="text-[13px] font-medium text-foreground"
                >
                  {label}
                </span>
                <span className="text-xs text-foreground-600">
                  {description}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span id={inAppId} className="text-xs text-foreground-600">
                  In app
                </span>
                <Switch
                  size="sm"
                  checked={preference.inApp}
                  aria-labelledby={`${nameId} ${inAppId}`}
                  aria-disabled={isBusy}
                  onCheckedChange={(checked) => {
                    if (!isBusy) {
                      setInApp(type, checked);
                    }
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p role="status" className="sr-only">
        {isBusy ? "Saving…" : ""}
      </p>
    </div>
  );
};

export { NotificationSettings };
