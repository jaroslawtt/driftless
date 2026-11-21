import { useSyncExternalStore } from "react";
import {
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
} from "../../helpers/get-theme-script.helper";

// The device's theme choice (ADR-0028, decisions 1, 2 and 5). It reads and
// writes the same key the script in <head> reads, so the two cannot
// disagree. No key is "system": the theme follows `prefers-color-scheme`.
const THEME_CHOICES = ["system", "light", "dark"] as const;

type ThemeChoice = (typeof THEME_CHOICES)[number];
type ResolvedTheme = Exclude<ThemeChoice, "system">;

type Listener = () => void;

const DARK_QUERY = "(prefers-color-scheme: dark)";

const META_SELECTOR = `meta[name=${JSON.stringify("theme-color")}]`;

const listeners = new Set<Listener>();

// "light" and "dark" are explicit; a missing key, "system", anything else and
// a storage that throws are the system's, as the script treats them.
const getThemeChoice = (): ThemeChoice => {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);

    return value === "dark" || value === "light" ? value : "system";
  } catch {
    return "system";
  }
};

const getIsSystemDark = (): boolean => {
  try {
    return window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
};

const getResolvedTheme = (): ResolvedTheme => {
  const choice = getThemeChoice();

  if (choice === "system") {
    return getIsSystemDark() ? "dark" : "light";
  }

  return choice;
};

// Switches transitions off for one frame, so a theme change repaints at once
// instead of animating every colour (ADR-0028, decision 5).
const pauseTransitions = (): void => {
  const style = document.createElement("style");

  style.textContent = "*, *::before, *::after { transition: none !important; }";
  document.head.append(style);
  // Reading a style forces the browser to take the change before the rule goes.
  void window.getComputedStyle(document.documentElement).opacity;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      style.remove();
    });
  });
};

// Puts the resolved theme on <html> and in the window colour; does nothing
// when the page already shows it.
const applyTheme = (): void => {
  const root = document.documentElement;
  const theme = getResolvedTheme();
  const isDark = theme === "dark";

  if (root.classList.contains("dark") !== isDark) {
    pauseTransitions();
    root.classList.toggle("dark", isDark);
  }

  root.style.colorScheme = isDark ? "dark" : "light";

  for (const tag of document.querySelectorAll(META_SELECTOR)) {
    tag.setAttribute("content", isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
  }
};

const notify = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

// Hears a change of the key made in another tab (`storage` fires only
// there), a change of the OS theme (which matters in System) and
// `setThemeChoice` of this tab. Each applies the theme before telling the
// listener.
const subscribeToTheme = (listener: Listener): (() => void) => {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyTheme();
      listener();
    }
  };
  const onSystemChange = (): void => {
    if (getThemeChoice() === "system") {
      applyTheme();
      listener();
    }
  };
  const query =
    typeof window.matchMedia === "function"
      ? window.matchMedia(DARK_QUERY)
      : null;

  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  query?.addEventListener("change", onSystemChange);

  return (): void => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    query?.removeEventListener("change", onSystemChange);
  };
};

// Writes the choice (a storage that throws still changes this page), applies
// it and tells this tab's subscribers; other tabs hear `storage`.
const setThemeChoice = (choice: ThemeChoice): void => {
  try {
    if (choice === "system") {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, choice);
    }
  } catch {
    // The choice then lasts until the page is left.
  }

  applyTheme();
  notify();
};

const isThemeChoice = (value: string): value is ThemeChoice =>
  THEME_CHOICES.some((choice) => choice === value);

// `null` on the server and in the first client render, so hydration never
// differs from the server's HTML; the real choice follows.
const useThemeChoice = (): ThemeChoice | null => {
  return useSyncExternalStore(subscribeToTheme, getThemeChoice, () => null);
};

// The theme on screen (System resolved to the OS's), `null` on the server.
const useResolvedTheme = (): ResolvedTheme | null => {
  return useSyncExternalStore(subscribeToTheme, getResolvedTheme, () => null);
};

export {
  getResolvedTheme,
  getThemeChoice,
  isThemeChoice,
  type ResolvedTheme,
  setThemeChoice,
  subscribeToTheme,
  THEME_CHOICES,
  type ThemeChoice,
  useResolvedTheme,
  useThemeChoice,
};
