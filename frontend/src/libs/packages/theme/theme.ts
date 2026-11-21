import { useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY } from "../../helpers/get-theme-script.helper";

// The device's theme choice (ADR-0028, decisions 1 and 2), for the switch of
// ticket dark-theme/05; nothing draws it yet. It reads the same key the
// script in <head> reads, so the two cannot disagree.
type ThemeChoice = "dark" | "light";

type Listener = () => void;

const listeners = new Set<Listener>();

// Only an explicit "dark" is dark; a missing key, "light", anything else and
// a storage that throws are light, as the script treats them.
const getThemeChoice = (): ThemeChoice => {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
};

// Hears a change of the key made in another tab (`storage` fires only
// there) and `notifyThemeChanged` of this one.
const subscribeToTheme = (listener: Listener): (() => void) => {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      listener();
    }
  };

  listeners.add(listener);
  window.addEventListener("storage", onStorage);

  return (): void => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

// Tells this tab's subscribers that the key was written here.
const notifyThemeChanged = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

// `null` on the server and in the first client render, so hydration never
// differs from the server's HTML; the real choice follows.
const useThemeChoice = (): ThemeChoice | null => {
  return useSyncExternalStore(subscribeToTheme, getThemeChoice, () => null);
};

export {
  getThemeChoice,
  notifyThemeChanged,
  subscribeToTheme,
  type ThemeChoice,
  useThemeChoice,
};
