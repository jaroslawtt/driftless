"use client";
import { DocumentAccess } from "@shared/index";
import { type FC, useState } from "react";
import { isCollaborationFinal } from "../../helpers/helpers";
import {
  type AutosaveStatus,
  type CollaborationStatus,
} from "../../types/types";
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

// A stored document's connection (ADR-0010, decisions 9 and 11).
const COLLABORATION_LABEL = {
  connecting: "Connecting…",
  saving: "Saving…",
  saved: "Saved",
  offline: "Offline — changes will sync when you reconnect",
  "access-changed": "Your access to this document changed.",
  "access-revoked": "You no longer have access to this document.",
  unavailable: "This document is no longer available to you.",
  deleted: "This document was deleted.",
  "cannot-open": "This document can't be opened for editing.",
  "protocol-conflict": "This document was changed elsewhere.",
  "too-large": "This document is too large to save.",
  "invalid-change": "This change couldn't be saved.",
  "schema-mismatch": "A new version is available.",
  "rate-limited":
    "Too many changes at once. Your latest edits may not be saved.",
  "content-error": "This document has content this page can't show.",
  "reloaded-elsewhere": "This document was reloaded elsewhere.",
  closed: "The connection to this document was closed.",
} as const satisfies Record<CollaborationStatus, string>;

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

// What the screen reader hears besides problems: "Saved" once, when the
// document is saved again after a problem that a later save ends (a failed
// save, a dropped connection), so the user learns the problem is over.
type Announcement = {
  status: string;
  hasFailed: boolean;
  text: string;
};

const useRecoveryAnnouncement = ({
  status,
  isFailed,
  isSaved,
}: {
  status: string;
  isFailed: boolean;
  isSaved: boolean;
}): string => {
  const [announcement, setAnnouncement] = useState<Announcement>({
    status,
    hasFailed: false,
    text: "",
  });

  // Adjusted while rendering, not in an effect: the announcement follows the
  // status it is derived from within the same render.
  if (announcement.status !== status) {
    const isRecovered = isSaved && announcement.hasFailed;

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

type StatusViewProperties = {
  // Progress to show, not announce.
  progress: string;
  // A problem to announce (alert), or "".
  problem: string;
  announcement: string;
  onRetry: (() => void) | null;
  onReload: (() => void) | null;
};

const StatusView: FC<StatusViewProperties> = ({
  progress,
  problem,
  announcement,
  onRetry,
  onReload,
}) => {
  return (
    <div className="flex items-center gap-2">
      {/* One of the two is empty; the alert stays in the page either way. */}
      <span className="text-[12.5px] text-muted-foreground">
        {progress}
        <span role="alert">{problem}</span>
      </span>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {onRetry !== null && (
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          onClick={onRetry}
        >
          Retry
        </Button>
      )}
      {onReload !== null && (
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          onClick={onReload}
        >
          Reload
        </Button>
      )}
    </div>
  );
};

type ConnectionStatusProperties = {
  status: CollaborationStatus;
  isViewer: boolean;
  onReload: () => void;
};

// Where a stored document's connection stands: "Connecting…" until the
// first sync, "Saving…" while the server has not acknowledged a change of
// this tab, "Saved", "Offline — changes will sync when you reconnect"
// while attempts go on, and a refusal for good — each with its message and
// Reload, which starts over from the room's state. Offline and the
// refusals are problems (alert); "Saved" after Offline is announced once.
// A viewer has no progress to show (ViewOnlyBadge stands here), only a
// refusal.
const ConnectionStatus: FC<ConnectionStatusProperties> = ({
  status,
  isViewer,
  onReload,
}) => {
  const isFinal = isCollaborationFinal(status);
  const isProblemStatus = isFinal || status === "offline";
  const announcement = useRecoveryAnnouncement({
    status,
    isFailed: status === "offline",
    isSaved: status === "saved",
  });

  if (isViewer && !isFinal) {
    return null;
  }

  return (
    <StatusView
      progress={isProblemStatus ? "" : COLLABORATION_LABEL[status]}
      problem={isProblemStatus ? COLLABORATION_LABEL[status] : ""}
      announcement={isViewer ? "" : announcement}
      onRetry={null}
      onReload={isFinal ? onReload : null}
    />
  );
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
// instead. On a stored document, which syncs live rather than saves, the
// connection's status stands here (ConnectionStatus).
const SaveStatus: FC = () => {
  const {
    status,
    document,
    access,
    collaboration,
    retry,
    reloadWithoutPrompt,
  } = useDocumentSave();
  const hasProblem = isProblem(status);
  const announcement = useRecoveryAnnouncement({
    status,
    // A conflict or a lost right to edit is not a failure that a later save
    // ends: saving stops.
    isFailed: hasProblem && !isFinal(status),
    isSaved: status === "saved",
  });
  const progress =
    hasProblem || (status === "idle" && document === null)
      ? ""
      : STATUS_LABEL[status];

  if (collaboration !== null) {
    return (
      <ConnectionStatus
        status={collaboration.status}
        isViewer={access === DocumentAccess.VIEWER}
        onReload={reloadWithoutPrompt}
      />
    );
  }

  if (access === DocumentAccess.VIEWER) {
    return null;
  }

  return (
    <StatusView
      progress={progress}
      problem={hasProblem ? STATUS_LABEL[status] : ""}
      announcement={announcement}
      onRetry={status === "error" ? retry : null}
      onReload={isFinal(status) ? reloadWithoutPrompt : null}
    />
  );
};

export { SaveStatus };
