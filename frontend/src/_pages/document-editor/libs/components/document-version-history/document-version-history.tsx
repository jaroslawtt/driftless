"use client";
import {
  DocumentAccess,
  type DocumentAccessValue,
  DocumentVersionLimit,
  type DocumentVersionMetadataDto,
} from "@shared/index";
import { type FC, useState } from "react";
import { type Doc } from "yjs";
import { getCurrentDocumentContent } from "../../helpers/get-current-document-content.helper";
import {
  formatDocumentVersionBytes,
  formatDocumentVersionDate,
  getDocumentVersionAuthor,
  getDocumentVersionTitle,
  isCollaborationFinal,
  isDocumentVersionProtected,
} from "../../helpers/helpers";
import {
  type RestorePreparation,
  useDocumentVersionHistory,
} from "../../hooks/use-document-version-history.hook";
import {
  type SavedChangesResult,
  useDocumentSave,
} from "../document-save-provider/document-save-provider";
import { DocumentVersionPreview } from "../document-version-preview/document-version-preview";
import { DocumentVersionRestoreDialog } from "../document-version-restore-dialog/document-version-restore-dialog";
import { DocumentVersionCheckpointDialog } from "./document-version-checkpoint-dialog";
import { DocumentVersionDeleteDialog } from "./document-version-delete-dialog";
import { Icon } from "~/libs/components/components";
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Spinner,
} from "~/libs/components/ui/ui";

// A connection that ended for good: the document is gone, trashed, the
// session is another's or access was taken away. The history panel goes
// with it, and with it everything it loaded.
const UNAVAILABLE_STATUSES: ReadonlySet<string> = new Set([
  "access-revoked",
  "deleted",
  "generation-changed",
  "session-changed",
  "signed-out",
  "trashed",
]);

type Properties = {
  documentId: string;
  userId: string;
  access: DocumentAccessValue;
  isArchived: boolean;
  // The page's Y.Doc: "Current document" reads it when it is chosen, and
  // only reads it.
  yDocument: Doc;
  // The Y.Doc holds the room's content (the first sync is done), so what it
  // says is the document and not a blank.
  isDocumentReady: boolean;
  // The page is stopped for good (a final status): restore needs a live
  // page, since it ends by loading the page again on the new generation.
  isStopped: boolean;
  // Resolves once the room has acknowledged every change of this tab, or
  // false when it did not in time (DocumentSaveProvider).
  waitForSavedChanges: () => Promise<SavedChangesResult>;
  // Loads the page again, no "Leave site?" (DocumentSaveProvider).
  reloadWithoutPrompt: () => void;
  onRestoreLockChange: (isLocked: boolean) => void;
};

const KIND_CLASS =
  "rounded-sm border px-1.5 py-px text-[11px] text-foreground-600";

const DocumentVersionHistoryRoot: FC<Properties> = ({
  documentId,
  userId,
  access,
  isArchived,
  yDocument,
  isDocumentReady,
  isStopped,
  waitForSavedChanges,
  reloadWithoutPrompt,
  onRestoreLockChange,
}) => {
  const isOwner = access === DocumentAccess.OWNER;
  const history = useDocumentVersionHistory({ documentId, isOwner });
  const [isOpen, setIsOpen] = useState(false);
  const [isCheckpointOpen, setIsCheckpointOpen] = useState(false);
  const [deleting, setDeleting] = useState<DocumentVersionMetadataDto | null>(
    null,
  );
  const [restoring, setRestoring] = useState<DocumentVersionMetadataDto | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  const {
    timeline,
    preview,
    compare,
    compareSource,
    currentDocument,
    previous,
    memberEmails,
    isGone,
  } = history;
  const canCheckpoint = access !== DocumentAccess.VIEWER && !isArchived;
  const canDelete = isOwner && !isArchived;
  const canRestore =
    isOwner &&
    !isArchived &&
    !isStopped &&
    timeline.status === "ready" &&
    timeline.restoreEnabled;
  const items = timeline.status === "ready" ? timeline.items : [];

  const handleOpenChange = (next: boolean): void => {
    setIsOpen(next);
    setNotice("");

    if (next) {
      history.open();
    } else {
      history.close();
      setIsCheckpointOpen(false);
      setDeleting(null);
      setRestoring(null);
    }
  };

  // Step 1 of a restore: this tab's own changes must be on the server
  // first, since the replacement closes the room and a change still on its
  // way would be lost; only then the server prepares the confirmation.
  const handlePrepare = async (): Promise<RestorePreparation> => {
    const saved = await waitForSavedChanges();

    switch (saved.status) {
      case "saved":
        break;
      case "final":
        // The page ended: nothing to prepare from it, the dialog closes.
        setRestoring(null);

        return { status: "error", reason: "final", message: "" };
      case "timeout":
        return { status: "error", reason: "unsaved", message: "" };
      default: {
        const exhaustive: never = saved;

        return exhaustive;
      }
    }

    return await history.prepareRestore();
  };

  const handleCreate = async (name: string) => {
    const result = await history.createCheckpoint(name);

    if (result.status === "success") {
      setNotice(`Saved “${name.trim()}”.`);
    }

    return result;
  };

  const handleDelete = async (versionId: string) => {
    const result = await history.deleteVersion(versionId);

    if (result.status === "success") {
      setNotice(
        `Version deleted. ${formatDocumentVersionBytes(result.freedBytes)} of protected history freed.`,
      );
    }

    return result;
  };

  const deletable = (version: DocumentVersionMetadataDto): boolean => {
    return canDelete && isDocumentVersionProtected(version);
  };

  return (
    <Sheet open={isOpen} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Version history"
          className="size-[30px] text-foreground-600"
        >
          <Icon name="clock" className="size-[15px]" />
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full gap-3 p-0 sm:max-w-[960px]">
        <SheetHeader className="border-b p-4 pr-12">
          <SheetTitle>Version history</SheetTitle>
          <SheetDescription>
            Earlier states of this document. Looking at one never changes the
            document.
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
          <p
            role="status"
            aria-live="polite"
            className="min-h-4 text-[12.5px] text-foreground-600"
          >
            {notice}
          </p>
          {isGone && (
            <p role="alert" className="text-[13px] text-foreground-700">
              You no longer have access to this document&apos;s history.
            </p>
          )}
          {!isGone && preview !== null && (
            <DocumentVersionPreview
              view={preview}
              compare={compare}
              compareSource={compareSource}
              currentDocument={currentDocument}
              previous={previous}
              items={items}
              userId={userId}
              memberEmails={memberEmails}
              onDelete={
                canDelete
                  ? (versionId) => {
                      const target = items.find(
                        (item) => item.id === versionId,
                      );

                      if (target !== undefined && deletable(target)) {
                        setDeleting(target);
                      }
                    }
                  : null
              }
              onRestore={
                canRestore
                  ? (versionId) => {
                      const target = items.find(
                        (item) => item.id === versionId,
                      );

                      if (target !== undefined) {
                        setNotice("");
                        setRestoring(target);
                      }
                    }
                  : null
              }
              onBack={history.closeVersion}
              onCompareWith={history.compareWith}
              onCompareWithCurrent={
                isDocumentReady
                  ? () => {
                      history.compareWithCurrent(
                        getCurrentDocumentContent(yDocument),
                      );
                    }
                  : null
              }
              onShowPrevious={(historySequence) => {
                void history.showPrevious(historySequence);
              }}
              onHidePrevious={history.hidePrevious}
              onRetry={(versionId) => {
                if (versionId === preview.versionId) {
                  history.showVersion(versionId);
                } else {
                  history.retryCompare(versionId);
                }
              }}
            />
          )}
          {!isGone && preview === null && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {canCheckpoint && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setNotice("");
                      setIsCheckpointOpen(true);
                    }}
                  >
                    Name this version
                  </Button>
                )}
                {access !== DocumentAccess.VIEWER && isArchived && (
                  <p className="text-[12.5px] text-foreground-600">
                    Unarchive the document to name a version.
                  </p>
                )}
                {isOwner && (
                  <p className="text-[12.5px] text-foreground-600">
                    Named versions: up to {DocumentVersionLimit.NAMED_COUNT},{" "}
                    {formatDocumentVersionBytes(
                      DocumentVersionLimit.PROTECTED_BYTES,
                    )}{" "}
                    in all with versions kept before a restore. Delete one to
                    free space.
                  </p>
                )}
              </div>
              {timeline.status === "loading" && (
                <p
                  role="status"
                  className="flex items-center gap-2 text-[13px] text-foreground-600"
                >
                  <Spinner className="size-4" /> Loading history…
                </p>
              )}
              {timeline.status === "error" && (
                <div role="alert" className="flex flex-col items-start gap-2">
                  <p className="text-[13px] text-destructive">
                    {timeline.message}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void history.retry();
                    }}
                  >
                    Try again
                  </Button>
                </div>
              )}
              {timeline.status === "ready" && items.length === 0 && (
                <p className="text-[13px] text-foreground-600">
                  No earlier versions yet. They appear as the document is
                  edited.
                </p>
              )}
              {timeline.status === "ready" && items.length > 0 && (
                <ul
                  aria-label="Versions, newest first"
                  className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto"
                >
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className="flex min-w-0 items-center gap-2 rounded-lg border p-1"
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md p-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                        onClick={() => {
                          history.showVersion(item.id);
                        }}
                      >
                        <span className="flex max-w-full items-center gap-2">
                          <span className="truncate text-[13.5px] font-medium">
                            {getDocumentVersionTitle(item)}
                          </span>
                          {isDocumentVersionProtected(item) && (
                            <span className={KIND_CLASS}>Kept</span>
                          )}
                        </span>
                        <span className="text-[12.5px] text-foreground-600">
                          {formatDocumentVersionDate(item.createdAt)} ·{" "}
                          {getDocumentVersionAuthor(item, userId, memberEmails)}
                        </span>
                      </button>
                      {deletable(item) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="shrink-0 text-destructive"
                          aria-label={`Delete ${getDocumentVersionTitle(item)}, ${formatDocumentVersionDate(item.createdAt)}`}
                          onClick={() => {
                            setNotice("");
                            setDeleting(item);
                          }}
                        >
                          Delete
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {timeline.status === "ready" && timeline.nextCursor !== null && (
                <div className="flex flex-col items-start gap-1">
                  {timeline.more.status === "error" && (
                    <p role="alert" className="text-[12.5px] text-destructive">
                      {timeline.more.message}
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-disabled={timeline.more.status === "loading"}
                    onClick={() => {
                      void history.loadMore();
                    }}
                  >
                    {timeline.more.status === "loading"
                      ? "Loading…"
                      : timeline.more.status === "error"
                        ? "Try again"
                        : "Load older versions"}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
        <DocumentVersionCheckpointDialog
          isOpen={isCheckpointOpen}
          onOpenChange={setIsCheckpointOpen}
          onCreate={handleCreate}
        />
        <DocumentVersionRestoreDialog
          version={isGone ? null : restoring}
          onClose={() => {
            setRestoring(null);
          }}
          onPrepare={handlePrepare}
          onRestore={history.restoreVersion}
          onRestored={reloadWithoutPrompt}
          onLockedChange={onRestoreLockChange}
        />
        <DocumentVersionDeleteDialog
          version={deleting}
          onClose={() => {
            setDeleting(null);
          }}
          onDelete={handleDelete}
        />
      </SheetContent>
    </Sheet>
  );
};

// The History button of the editor's top bar and the panel it opens
// (ADR-0017; ticket version-history/05). Only a stored document has a
// history: a draft has none. Every role with access reads it (a member from
// the point of their own joining on; the server decides); naming a version
// is for the owner and editors of an active document, deleting a named or
// before-restore version for the owner of one. Restoring (ticket
// version-history/06) is the owner's too, of an active document, from the
// preview of a version that can be shown, and only while the server says it
// is on (`restoreEnabled`) and the page is live: a confirmation dialog
// (DocumentVersionRestoreDialog) prepares and confirms it, and the page
// starts over on the new generation once the server has answered.
//
// The panel is keyed by document, user and role, so a page drawn for
// another of them starts with nothing, and it goes when the connection ends
// for good (sign-out, another user, access revoked, Trash): what it loaded
// is dropped with it. An answer still out then lands nowhere
// (useDocumentVersionHistory).
const DocumentVersionHistory: FC = () => {
  const {
    access,
    document,
    user,
    isArchived,
    yDocument,
    collaboration,
    waitForSavedChanges,
    reloadWithoutPrompt,
    isRestoreConfirming,
    setRestoreConfirming,
  } = useDocumentSave();
  // A restore that is being confirmed ends the page with its own 4411
  // (`generation-changed`), maybe before its answer: the panel, with its
  // dialog, stays until the answer reloads the page. The flag lives in the
  // provider, so the status does not reload the page by itself meanwhile.
  const isKeptForRestore =
    isRestoreConfirming && collaboration?.status === "generation-changed";

  if (
    document === null ||
    (collaboration !== null &&
      UNAVAILABLE_STATUSES.has(collaboration.status) &&
      !isKeptForRestore)
  ) {
    return null;
  }

  return (
    <DocumentVersionHistoryRoot
      key={`${document.id}:${access}:${user.id}`}
      documentId={document.id}
      userId={user.id}
      access={access}
      isArchived={isArchived}
      yDocument={yDocument}
      isDocumentReady={collaboration === null || collaboration.isSynced}
      isStopped={
        collaboration !== null && isCollaborationFinal(collaboration.status)
      }
      waitForSavedChanges={waitForSavedChanges}
      reloadWithoutPrompt={reloadWithoutPrompt}
      onRestoreLockChange={setRestoreConfirming}
    />
  );
};

export { DocumentVersionHistory };
