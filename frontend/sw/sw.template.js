// Service worker of the app (ADR-0023, decisions 1 and 8). GENERATED into
// public/sw.js by scripts/generate-sw.mjs: the build id below changes with
// every build, so the browser sees new bytes and reinstalls the worker.
// It caches only static files and one client-rendered offline shell. Pages,
// RSC answers, server actions and API calls are never stored.

const BUILD_ID = "__BUILD_ID__";
const CACHE_PREFIX = "shell-";
const CACHE_NAME = `${CACHE_PREFIX}${BUILD_ID}`;
const ICON_PATHS = ["/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];

/* __ROUTING__ */

const STATIC_URL_PATTERN = /\/_next\/static\/[^"'\\\s)(<>]+/g;

const findStaticUrls = (text) => {
  return Array.from(new Set(text.match(STATIC_URL_PATTERN) ?? []));
};

const fetchOk = async (url) => {
  const response = await fetch(url, { cache: "reload" });

  if (!response.ok) {
    throw new Error(`Precache of ${url} failed with ${response.status}`);
  }

  return response;
};

// Everything or nothing: any failed file fails the install, and the previous
// worker (and its cache) stays in charge.
const precache = async () => {
  const entries = new Map();
  const shell = await fetchOk(OFFLINE_SHELL_PATH);
  const shellText = await shell.clone().text();

  entries.set(OFFLINE_SHELL_PATH, shell);

  const stylesheetUrls = [];

  for (const url of findStaticUrls(shellText)) {
    const response = await fetchOk(url);

    entries.set(url, response);

    if (url.split("?")[0].endsWith(".css")) {
      stylesheetUrls.push(url);
    }
  }

  // Fonts are named only in the stylesheets.
  for (const url of stylesheetUrls) {
    const css = await entries.get(url).clone().text();

    for (const assetUrl of findStaticUrls(css)) {
      if (!entries.has(assetUrl)) {
        entries.set(assetUrl, await fetchOk(assetUrl));
      }
    }
  }

  for (const path of ICON_PATHS) {
    entries.set(path, await fetchOk(path));
  }

  const cache = await caches.open(CACHE_NAME);

  await Promise.all(
    Array.from(entries, ([url, response]) => cache.put(url, response)),
  );
};

self.addEventListener("install", (event) => {
  // skipWaiting only after the whole cache is written.
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();

      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

const answerNavigation = async (request) => {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const shell = await cache.match(OFFLINE_SHELL_PATH);

    if (shell) {
      return shell;
    }

    throw new Error("The offline shell is not cached");
  }
};

const answerStatic = async (request) => {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  return cached ?? fetch(request);
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const route = getRequestRoute({
    method: request.method,
    url: request.url,
    mode: request.mode,
    origin: self.location.origin,
    hasNextActionHeader: request.headers.has("next-action"),
    hasRscHeader: request.headers.has("rsc"),
  });

  if (route === "navigate") {
    event.respondWith(answerNavigation(request));
  } else if (route === "static") {
    event.respondWith(answerStatic(request));
  }
});
