"use client";

import { type FC } from "react";
import { useHasLocalChanges } from "../local-changes-provider/local-changes-provider";

type Properties = {
  documentId: string;
};

// "Unsent changes" after the title of a document whose changes in this
// browser have not reached the server yet (ADR-0014, decision 9; ticket
// offline-resilience/05): a local copy of the signed-in user is in
// IndexedDB. Drawn as the "Shared" badge, after it when both show, outside
// the title's link, whose name stays the title: a screen reader reads it
// as plain text after the title. The visible words carry the meaning,
// with no icon and not by colour; `title` only adds a hint for the mouse,
// so the badge is not focusable and repeats nothing in hidden text. It
// shows once the browser has read the store, without `aria-live`: a state,
// not an event. Nothing on the server or at hydration.
const UnsentChangesBadge: FC<Properties> = ({ documentId }) => {
  const hasLocalChanges = useHasLocalChanges(documentId);

  if (!hasLocalChanges) {
    return null;
  }

  return (
    <span
      title="Changes made in this browser haven't reached the server yet. Open the document to send them."
      className="inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px] whitespace-nowrap text-foreground-600"
    >
      Unsent changes
    </span>
  );
};

export { UnsentChangesBadge };
