// The browser of a user agent, in the order that matters: Edge, Opera and
// Samsung Internet also say "Chrome", Chrome also says "Safari".
const BROWSERS = [
  { name: "Edge", pattern: /\bEdg(?:e|A|iOS)?\//u },
  { name: "Opera", pattern: /\b(?:OPR|Opera)\//u },
  { name: "Samsung Internet", pattern: /\bSamsungBrowser\//u },
  { name: "Firefox", pattern: /\b(?:Firefox|FxiOS)\//u },
  { name: "Chrome", pattern: /\b(?:Chrome|CriOS|Chromium)\//u },
  { name: "Safari", pattern: /\bVersion\/[\d.]+.*\bSafari\//u },
] as const;

// The system, in the order that matters: an iPhone says "like Mac OS X",
// Android says "Linux", ChromeOS says "X11".
const SYSTEMS = [
  { name: "iOS", pattern: /\b(?:iPhone|iPod)\b/u },
  { name: "iPadOS", pattern: /\biPad\b/u },
  { name: "Android", pattern: /\bAndroid\b/u },
  { name: "ChromeOS", pattern: /\bCrOS\b/u },
  { name: "Windows", pattern: /\bWindows\b/u },
  { name: "macOS", pattern: /\bMac OS X\b|\bMacintosh\b/u },
  { name: "Linux", pattern: /\bLinux\b/u },
] as const;

// "Chrome on macOS", "Firefox", "Android" or null (ADR-0024, decision 6): a
// small reading of the user agent the session began with, no library. What
// it cannot read is null, and the page says "Unknown device". The user agent
// is the browser's own word, a hint and no proof.
const getSessionDevice = (userAgent: null | string): null | string => {
  if (userAgent === null) {
    return null;
  }

  const browser = BROWSERS.find(({ pattern }) => pattern.test(userAgent));
  const system = SYSTEMS.find(({ pattern }) => pattern.test(userAgent));

  if (browser !== undefined && system !== undefined) {
    return `${browser.name} on ${system.name}`;
  }

  return browser?.name ?? system?.name ?? null;
};

export { getSessionDevice };
