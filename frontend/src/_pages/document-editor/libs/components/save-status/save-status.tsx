"use client";
import { DocumentAccess } from "@shared/index";
import { type FC, useState } from "react";
import { type AutosaveStatus } from "../../types/types";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { Button } from "~/libs/components/ui/ui";

const STATUS_LABEL = {
  idle: "Saved",
  pending: "Saving…",
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn't save",
  "too-large": "This document is too large to save",
  invalid: "This document can't be saved",
  conflict: "Someone else changed this document. Your edits here aren't saved.",
  forbidden:
    "You no longer have access to edit this document. Your edits here aren't saved.",
} as const satisfies Record<AutosaveStatus, string>;

const ACTION_CLASS = "h-[26px] px-2.5 text-[12px] text-foreground-700";

// Saving has stopped for good: the way forward is loading the page again.
const isFinal = (status: AutosaveStatus): boolean => {
  return status === "conflict" || status === "forbidden";
};

// Statuses that are a problem to report, not progress to show.
const isProblem = (status: AutosaveStatus): boolean => {
  return (
    isFinal(status) ||
    status === "error" ||
    status === "invalid" ||
    status === "too-large"
  );
};

// What the screen reader hears besides problems: "Saved" once, when a save
// goes through after a failed one, so the user learns the problem is over.
type Announcement = {
  status: AutosaveStatus;
  hasFailed: boolean;
  text: string;
};

const useRecoveryAnnouncement = (status: AutosaveStatus): string => {
  const [announcement, setAnnouncement] = useState<Announcement>({
    status,
    hasFailed: false,
    text: "",
  });

  // Adjusted while rendering, not in an effect: the announcement follows the
  // status it is derived from within the same render.
  if (announcement.status !== status) {
    const isRecovered = status === "saved" && announcement.hasFailed;
    // A conflict or a lost right to edit is not a failure that a later save
    // ends: saving stops.
    const isFailed = isProblem(status) && !isFinal(status);

    setAnnouncement({
      status,
      hasFailed: isFailed || (announcement.hasFailed && !isRecovered),
      text: isRecovered
        ? STATUS_LABEL.saved
        : isFailed
          ? ""
          : announcement.text,
    });
  }

  return announcement.text;
};

// Where saving stands, in the top bar: "Saving…" from the first edit until
// the save is back, "Saved", "Couldn't save" with Retry, why the backend
// refused the document (too large, cannot be stored), and, when someone else
// — another person or another tab — saved first, that message with Reload;
// Reload too when the owner took away the right to edit while the page was
// open (403, 404), with no Retry: the same save would be refused again.
// A new document that has not been created yet shows nothing: the Draft
// badge says it.
//
// Progress is shown, not announced: a screen reader would hear "Saving…"
// and "Saved" after every pause in typing. Problems go to an alert region,
// which is always in the page so that its new text is read out, and the
// "Saved" that ends a problem to a status region of its own. The buttons
// sit outside both, so they are not read out with every change.
//
// Retry sends the failed save again and puts the caret back in the text:
// the button goes away as the save starts, and focus would fall to the
// page. Reload loads the page again, the other save's text with it; until
// then this tab's text stays in the editor, unsaved, so it can still be
// copied, and closing or reloading the tab asks first (beforeunload,
// DocumentSaveProvider). Reload itself does not ask: pressing it is the
// choice to drop those edits (reloadWithoutPrompt).
//
// A viewer's page saves nothing (ADR-0008): ViewOnlyBadge stands here
// instead.
const SaveStatus: FC = () => {
  const { status, document, access, retry, reloadWithoutPrompt } =
    useDocumentSave();
  const announcement = useRecoveryAnnouncement(status);
  const hasProblem = isProblem(status);
  const progress =
    hasProblem || (status === "idle" && document === null)
      ? ""
      : STATUS_LABEL[status];

  if (access === DocumentAccess.VIEWER) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      {/* One of the two is empty; the alert stays in the page either way. */}
      <span className="text-[12.5px] text-muted-foreground">
        {progress}
        <span role="alert">{hasProblem ? STATUS_LABEL[status] : ""}</span>
      </span>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {status === "error" && (
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          onClick={retry}
        >
          Retry
        </Button>
      )}
      {isFinal(status) && (
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          onClick={reloadWithoutPrompt}
        >
          Reload
        </Button>
      )}
    </div>
  );
};

export { SaveStatus };
