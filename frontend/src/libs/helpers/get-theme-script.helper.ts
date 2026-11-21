const THEME_STORAGE_KEY = "driftless-theme";

// The window colour of the dark theme: the dark `--background`, oklch(0.2),
// as hex (ADR-0028, decision 9).
// How long the script keeps rewriting `theme-color` tags that appear later
// (React re-creates one at hydration).
const WATCH_MS = 10_000;

const DARK_THEME_COLOR = "#161616";

type GetThemeScriptOptions = {
  // The "system" value follows `prefers-color-scheme`. The branch is built
  // but left off until the theme switch exists (ticket dark-theme/05): now
  // only the explicit value "dark" turns the dark theme on.
  isSystemEnabled?: boolean;
};

// The text of the inline script that stands first in <head> of the root
// layout (ADR-0028, decision 1). It runs before the first paint and before
// React, reads the device's choice and, for a dark one, puts the class `dark`
// and `color-scheme: dark` on <html>; any other value, no value and a storage
// that throws leave the light theme. The `meta name="theme-color"` tags are
// not parsed yet when the script runs, so their `content` is rewritten once
// the document is parsed, and again for tags added while the page hydrates.
const getThemeScript = ({
  isSystemEnabled = false,
}: GetThemeScriptOptions = {}): string => {
  const systemCondition = isSystemEnabled
    ? ` || (value === ${JSON.stringify("system")} && matchMedia(${JSON.stringify("(prefers-color-scheme: dark)")}).matches)`
    : "";

  return `try {
  var value = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
  if (value === "dark"${systemCondition}) {
    var root = document.documentElement;
    root.classList.add("dark");
    root.style.colorScheme = "dark";
    var paint = function () {
      var tags = document.querySelectorAll('meta[name="theme-color"]');
      for (var index = 0; index < tags.length; index += 1) {
        tags[index].setAttribute("content", ${JSON.stringify(DARK_THEME_COLOR)});
      }
    };
    var watch = function () {
      paint();
      if (typeof MutationObserver === "function" && document.head) {
        // React puts its own light tag back when it hydrates the head.
        var observer = new MutationObserver(paint);
        observer.observe(document.head, { childList: true });
        setTimeout(function () { observer.disconnect(); }, ${WATCH_MS});
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", watch);
    } else {
      watch();
    }
  }
} catch (error) {}`;
};

export { DARK_THEME_COLOR, getThemeScript, THEME_STORAGE_KEY };
