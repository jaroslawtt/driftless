"use client";
import {
  type FC,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { SettingsCardId } from "../../constants/constants";
import { SettingsCard } from "../settings-card/settings-card";
import { SettingsRow } from "../settings-row/settings-row";
import { Switch } from "~/libs/components/ui/ui";
import {
  isOfflineStorageAvailable,
  readOfflineAvailable,
  writeOfflineAvailable,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

type Properties = {
  // Whose flag and snapshots the switch reads and writes.
  userId: string;
};

const HINT =
  "Keep the documents you open in this browser so you can read them without a connection.";
const UNAVAILABLE_HINT =
  "This browser can't keep documents for reading without a connection.";

// Whether this browser has IndexedDB never changes while the page is open:
// nothing to subscribe to. The server answers true, so its HTML matches the
// first client render and a browser without it is drawn after hydration.
const subscribe = (): (() => void) => {
  return () => undefined;
};
const getServerSnapshot = (): boolean => true;

// The Offline card of /settings: "Make available offline" (ADR-0023, decision
// 3), moved here from the user menu. A flag of this browser, per user, kept
// in the offline database's `meta`: on unless the user turned it off here.
// Until the stored answer is read (`null`, also on the server) the switch is
// off and disabled, so a user who turned it off never sees it on. Off erases the user's
// snapshots in the same transaction and later snapshot writes answer
// `disabled`; on asks the browser for persistent storage. The switch moves
// only once the write is stored. Without IndexedDB nothing can be kept: the
// switch is off and disabled, and its hint says why.
const OfflineSection: FC<Properties> = ({ userId }) => {
  const switchId = useId();
  const hintId = useId();
  const [isOfflineAvailable, setIsOfflineAvailable] = useState<boolean | null>(
    null,
  );
  const isStorageAvailable = useSyncExternalStore(
    subscribe,
    isOfflineStorageAvailable,
    getServerSnapshot,
  );

  useEffect(() => {
    let isCancelled = false;

    void readOfflineAvailable(userId).then((isAvailable) => {
      if (!isCancelled) {
        setIsOfflineAvailable(isAvailable);
      }
    });

    return (): void => {
      isCancelled = true;
    };
  }, [userId]);

  const changeOfflineAvailable = (isAvailable: boolean): void => {
    void writeOfflineAvailable(userId, isAvailable).then((isStored) => {
      if (isStored) {
        setIsOfflineAvailable(isAvailable);
      }
    });
  };

  return (
    <SettingsCard
      id={SettingsCardId.OFFLINE}
      title="Offline"
      description="On this device."
    >
      <SettingsRow
        label={<label htmlFor={switchId}>Make available offline</label>}
        hint={
          <span id={hintId}>
            {isStorageAvailable ? HINT : UNAVAILABLE_HINT}
          </span>
        }
        control={
          <Switch
            id={switchId}
            aria-describedby={hintId}
            checked={isStorageAvailable && isOfflineAvailable === true}
            disabled={!isStorageAvailable || isOfflineAvailable === null}
            onCheckedChange={changeOfflineAvailable}
          />
        }
      />
    </SettingsCard>
  );
};

export { OfflineSection };
