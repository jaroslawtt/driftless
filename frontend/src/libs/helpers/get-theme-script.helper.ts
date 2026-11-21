const THEME_STORAGE_KEY = "driftless-theme";

// The window colours of the two themes: the light `--background` and the dark
// one, oklch(0.2), as hex (ADR-0028, decision 9).
const DARK_THEME_COLOR = "#161616";
const LIGHT_THEME_COLOR = "#ffffff";

// How long the script keeps rewriting `theme-color` tags that appear later
// (React re-creates one at hydration).
const WATCH_MS = 10_000;

// The text of the inline script that stands first in <head> of the root
// layout (ADR-0028, decisions 1 and 2). It runs before the first paint and
// before React and reads the device's choice: "dark" and "light" are explicit,
// anything else (no key, "system", junk, a storage that throws) follows
// `prefers-color-scheme`. A dark result puts the class `dark` and
// `color-scheme: dark` on <html>. The `meta name="theme-color"` tags are not
// parsed yet when the script runs, so their `content` is rewritten once the
// document is parsed, and again for tags added while the page hydrates; it is
// left to the tags' own media queries when the OS decides and it is light.
const getThemeScript = (): string => {
  return `(function () {
  var value = null;
  try { value = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}); } catch (error) {}
  var isDark = value === "dark";
  if (value !== "dark" && value !== "light") {
    try { isDark = matchMedia(${JSON.stringify("(prefers-color-scheme: dark)")}).matches; } catch (error) {}
  }
  var root = document.documentElement;
  if (isDark) {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  }
  if (!isDark && value !== "light") {
    return;
  }
  // Reads the state when it runs, never what was true at load: the page may
  // switch theme (the store's applyTheme) while this observer is still alive.
  // Dark on <html> is the dark colour; an explicit light in the storage is the
  // light colour; light by the OS is left to the tags (the store sets them).
  var paint = function () {
    var color = null;
    if (root.classList.contains("dark")) {
      color = ${JSON.stringify(DARK_THEME_COLOR)};
    } else {
      try { if (localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}) === "light") { color = ${JSON.stringify(LIGHT_THEME_COLOR)}; } } catch (error) {}
    }
    if (color === null) {
      return;
    }
    var tags = document.querySelectorAll('meta[name="theme-color"]');
    for (var index = 0; index < tags.length; index += 1) {
      tags[index].setAttribute("content", color);
    }
  };
  var watch = function () {
    paint();
    if (typeof MutationObserver === "function" && document.head) {
      // React puts its own tag back when it hydrates the head.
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
})();`;
};

export {
  DARK_THEME_COLOR,
  getThemeScript,
  LIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
};
