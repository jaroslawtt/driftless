"use client";

import { usePathname } from "next/navigation";
import { type FC, useEffect } from "react";

const SERVICE_WORKER_URL = "/sw.js";

// The sign-in screens come before any session: the worker is registered once
// the user is past them (ADR-0023, decision 8). It knows nothing of the user.
const UNREGISTERED_PATHS = ["/sign-in", "/sign-up"];

// A published page is for guests who never opened the app (ADR-0029,
// decision 14): it registers no worker, and the worker ignores it.
const PUBLISHED_PREFIX = "/p";

const isUnregistered = (pathname: string): boolean => {
  return (
    UNREGISTERED_PATHS.includes(pathname) ||
    pathname === PUBLISHED_PREFIX ||
    pathname.startsWith(`${PUBLISHED_PREFIX}/`)
  );
};

// A dev server's hot reload fights a worker, so outside production it is
// registered only on request: NEXT_PUBLIC_SERVICE_WORKER=1 (and
// `pnpm sw:generate` first, since public/sw.js is a build product).
const isEnabled = (): boolean => {
  return (
    process.env.NODE_ENV === "production" ||
    process.env["NEXT_PUBLIC_SERVICE_WORKER"] === "1"
  );
};

const ServiceWorkerRegistration: FC = () => {
  const pathname = usePathname();
  const isSkipped = isUnregistered(pathname);

  useEffect(() => {
    if (isSkipped || !isEnabled() || !("serviceWorker" in navigator)) {
      return;
    }

    navigator.serviceWorker
      .register(SERVICE_WORKER_URL, { scope: "/", updateViaCache: "none" })
      .catch((error: unknown) => {
        console.warn(
          "Service worker registration failed",
          error instanceof Error ? error.name : "unknown error",
        );
      });
  }, [isSkipped]);

  return null;
};

export { ServiceWorkerRegistration };
