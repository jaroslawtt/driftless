"use client";

import Link from "next/link";
import { type FC, type MouseEvent, useSyncExternalStore } from "react";
import { getOfflineDocumentId } from "~/_pages/offline-document/libs/helpers/helpers";
import { OfflineDocument } from "~/_pages/offline-document/offline-document";

const subscribeToNothing = (): (() => void) => {
  return (): void => undefined;
};
const getAddressDocumentId = (): null | string => {
  return getOfflineDocumentId(window.location.pathname);
};
const getNoDocumentId = (): null => null;

// The offline shell (ADR-0023, decision 1). The service worker serves this
// prerendered page for any navigation the network did not answer, so the HTML
// was built for /offline-shell and is hydrated on another address: the first
// render must not read the address, the date or anything else that differs
// (React error 418). After mount it reads the address: `/documents/<id>` is
// the offline document view (ticket offline-first/05), any other address is
// today's screen (the offline list is ticket 04's).
const OfflineShellPage: FC = () => {
  // The server snapshot (null) is what hydration renders, so the first
  // render never depends on the address; the address is read right after.
  const documentId = useSyncExternalStore(
    subscribeToNothing,
    getAddressDocumentId,
    getNoDocumentId,
  );

  const handleRetry = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    window.location.reload();
  };

  if (documentId !== null) {
    return <OfflineDocument documentId={documentId} />;
  }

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
