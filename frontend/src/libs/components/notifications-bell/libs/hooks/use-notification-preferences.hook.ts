"use client";
import {
  type NotificationPreferencesResponseDto,
  type NotificationTypeValue,
} from "@shared/index";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  notificationPreferencesGetAction,
  notificationPreferencesUpdateAction,
} from "~/packages/notifications/notifications";

type PreferencesState =
  | { status: "error"; message: string }
  | { status: "loading" }
  | {
      status: "ready";
      preferences: NotificationPreferencesResponseDto["preferences"];
    };

type UseNotificationPreferences = {
  state: PreferencesState;
  // The type whose change is out; every switch is inert meanwhile.
  pendingType: NotificationTypeValue | null;
  // The backend's refusal of the last change, shown beside the switches.
  error: null | string;
  reload: () => void;
  setInApp: (type: NotificationTypeValue, inApp: boolean) => void;
};

// The notification settings (ADR-0021, decision 9): read when the section
// opens, and one `inApp` change at a time. The switches show only what the
// backend answered, never the click: a refused change leaves them as they
// were. Mounted only while the section is open; an answer that returns
// after it closed is dropped.
const useNotificationPreferences = (): UseNotificationPreferences => {
  const [state, setState] = useState<PreferencesState>({ status: "loading" });
  const [pendingType, setPendingType] = useState<NotificationTypeValue | null>(
    null,
  );
  const [error, setError] = useState<null | string>(null);
  const epoch = useRef(0);
  const isPending = useRef(false);

  const read = useCallback(async (): Promise<void> => {
    const current = epoch.current;
    const result = await notificationPreferencesGetAction();

    if (current !== epoch.current) {
      return;
    }

    setState(
      result.status === "success"
        ? { status: "ready", preferences: result.data.preferences }
        : { status: "error", message: result.message },
    );
  }, []);

  useEffect(() => {
    epoch.current += 1;
    void read();

    return (): void => {
      epoch.current += 1;
    };
  }, [read]);

  const reload = useCallback((): void => {
    setState({ status: "loading" });
    void read();
  }, [read]);

  const setInApp = useCallback(
    (type: NotificationTypeValue, inApp: boolean): void => {
      if (isPending.current) {
        return;
      }

      isPending.current = true;
      setPendingType(type);
      setError(null);

      const current = epoch.current;

      void notificationPreferencesUpdateAction(type, inApp).then((result) => {
        if (current !== epoch.current) {
          return;
        }

        isPending.current = false;
        setPendingType(null);

        if (result.status === "success") {
          setState({ status: "ready", preferences: result.data.preferences });
        } else {
          setError(result.message);
        }
      });
    },
    [],
  );

  return { state, pendingType, error, reload, setInApp };
};

export { useNotificationPreferences };
