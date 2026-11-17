"use client";

import Link from "next/link";
import { type FC, type MouseEvent } from "react";

// The offline shell (ADR-0023, decision 1). The service worker serves this
// prerendered page for any navigation the network did not answer, so the HTML
// was built for /offline-shell and is hydrated on another address: the first
// render must not read the address, the date or anything else that differs
// (React error 418). It reads no data yet; tickets 03-05 fill it in.
const OfflineShellPage: FC = () => {
  const handleRetry = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    window.location.reload();
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">You&apos;re offline</h1>
      <p className="text-foreground-600 max-w-sm text-sm">
        This page needs a connection. Check your network and try again.
      </p>
      <Link
        href="/"
        prefetch={false}
        onClick={handleRetry}
        className="text-sm font-medium underline underline-offset-4"
      >
        Try again
      </Link>
    </main>
  );
};

export default OfflineShellPage;
