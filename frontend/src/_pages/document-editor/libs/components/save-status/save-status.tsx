"use client";
import { DocumentAccess, type DocumentAccessValue } from "@shared/index";
import { type FC, useState } from "react";
import { isCollaborationFinal } from "../../helpers/helpers";
import {
  type CollaborationStatus,
  type DraftSaveStatus,
} from "../../types/types";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { Button } from "~/libs/components/ui/ui";

// The new document before it exists (ADR-0010, decision 6): idle shows
// nothing, the Draft badge says it.
const DRAFT_LABEL = {
  idle: "",
  saving: "Saving…",
  error: "Couldn't save",
  "too-large": "This document is too large to save",
  invalid: "This document can't be saved",
} as const satisfies Record<DraftSaveStatus, string>;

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
  trashed: "This document was moved to Trash.",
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

// Statuses that are a problem to report, not progress to show.
const isDraftProblem = (status: DraftSaveStatus): boolean => {
  return status === "error" || status === "invalid" || status === "too-large";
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
        ? COLLABORATION_LABEL.saved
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
  access: DocumentAccessValue;
  // "Saved" once after a problem (useRecoveryAnnouncement in SaveStatus).
  announcement: string;
  onReload: () => void;
};

// Where a stored document's connection stands: "Connecting…" until the
// first sync, "Saving…" while the server has not acknowledged a change of
// this tab, "Saved", "Offline — changes will sync when you reconnect"
// while attempts go on, and a refusal for good — each with its message and
// Reload, which starts over from the room's state. Offline and the
// refusals are problems (alert). A viewer has no progress to show
// (ViewOnlyBadge stands here), only a refusal. A document moved to Trash
// (ADR-0011, decision 6) offers Reload to its owner only: the page loaded
// again shows it in Trash, with Restore; a member's would be a 404.
const ConnectionStatus: FC<ConnectionStatusProperties> = ({
  status,
  access,
  announcement,
  onReload,
}) => {
  const isViewer = access === DocumentAccess.VIEWER;
  const isFinal = isCollaborationFinal(status);
  const isProblemStatus = isFinal || status === "offline";
  const canReload =
    isFinal && (status !== "trashed" || access === DocumentAccess.OWNER);

  if (isViewer && !isFinal) {
    return null;
  }

  return (
    <StatusView
      progress={isProblemStatus ? "" : COLLABORATION_LABEL[status]}
      problem={isProblemStatus ? COLLABORATION_LABEL[status] : ""}
      announcement={isViewer ? "" : announcement}
      onRetry={null}
      onReload={canReload ? onReload : null}
    />
  );
};

// Where saving stands, in the top bar. On a stored document, and on the
// new one once it exists, the connection's status (ConnectionStatus); the
// page that created the document says "Saving…" rather than
// "Connecting…" until the first sync, since its latest changes go with
// that sync. Before the new document exists: nothing until the first
// change (the Draft badge says it), "Saving…" while POST /documents is
// out, "Couldn't save" with Retry, and why the backend refused the
// document (too large, cannot be stored), where the same request would
// fail again.
//
// Progress is shown, not announced: a screen reader would hear "Saving…"
// and "Saved" after every pause in typing. Problems go to an alert region,
// which is always in the page so that its new text is read out, and the
// "Saved" that ends a problem — Offline, or a failed create — to a status
// region of its own. The buttons
// sit outside both, so they are not read out with every change.
//
// Retry sends the create again and puts the caret back in the text: the
// button goes away as the request starts, and focus would fall to the
// page. Reload, after a connection refused for good, loads the page
// again; until then the text stays in the editor, so it can still be
// copied, and closing or reloading the tab asks first (beforeunload,
// DocumentSaveProvider). Reload itself does not ask: pressing it is the
// choice to drop those changes (reloadWithoutPrompt).
//
// A viewer's page saves nothing (ADR-0008): ViewOnlyBadge stands here
// instead, and only a refusal for good shows.
const SaveStatus: FC = () => {
  const {
    draftStatus,
    isNew,
    access,
    collaboration,
    retry,
    reloadWithoutPrompt,
  } = useDocumentSave();
  const hasProblem = isDraftProblem(draftStatus);
  const connectionStatus =
    collaboration === null
      ? null
      : isNew && collaboration.status === "connecting"
        ? "saving"
        : collaboration.status;
  // One announcement across the draft and its connection: a create that
  // failed and then went through is announced "Saved" once the room has
  // acknowledged it, as Offline is when it ends.
  const announcement = useRecoveryAnnouncement({
    status: connectionStatus ?? `draft:${draftStatus}`,
    isFailed:
      connectionStatus === null ? hasProblem : connectionStatus === "offline",
    isSaved: connectionStatus === "saved",
  });

  if (connectionStatus !== null) {
    return (
      <ConnectionStatus
        status={connectionStatus}
        access={access}
        announcement={announcement}
        onReload={reloadWithoutPrompt}
      />
    );
  }

  return (
    <StatusView
      progress={hasProblem ? "" : DRAFT_LABEL[draftStatus]}
      problem={hasProblem ? DRAFT_LABEL[draftStatus] : ""}
      announcement={announcement}
      onRetry={draftStatus === "error" ? retry : null}
      onReload={null}
    />
  );
};

export { SaveStatus };
