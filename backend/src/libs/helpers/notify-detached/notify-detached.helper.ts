import { toSafeLogEntry } from "../to-safe-log-entry/to-safe-log-entry.helper";

// Calls an after-commit listener without waiting for it (ADR-0021, decision
// 2): the caller's answer never waits for the listener and never changes with
// it. A synchronous throw and a rejected promise are both logged with
// `toSafeLogEntry`, which keeps the row being written out of the log.
const notifyDetached = (
  label: string,
  call: () => Promise<void> | void,
): void => {
  try {
    void Promise.resolve(call()).catch((error: unknown) => {
      console.error(label, toSafeLogEntry(error));
    });
  } catch (error: unknown) {
    console.error(label, toSafeLogEntry(error));
  }
};

export { notifyDetached };
