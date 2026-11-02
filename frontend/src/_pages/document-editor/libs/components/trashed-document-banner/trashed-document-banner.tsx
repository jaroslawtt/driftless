"use client";
import { useRouter } from "next/navigation";
import { type FC, useState } from "react";
import { toast } from "sonner";
import { TRASH_PATH } from "../../constants/constants";
import { type DocumentCopyStatus } from "../../types/types";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from "~/libs/components/ui/ui";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  documentsPurgeAction,
  documentsRestoreAction,
} from "~/packages/documents/documents";

type Properties = {
  documentId: string;
  title: string;
  // When the purge deletes it: "18 Nov" (getTrashDeletionLabel).
  deletionLabel: string;
};

const COPY_MESSAGE = {
  saving: "Saving a copy…",
  error: "Couldn't save the copy",
  refused: "This copy can't be saved.",
  "session-changed": "You're signed in as another user now.",
} as const satisfies Record<Exclude<DocumentCopyStatus, "idle">, string>;

const BUTTON_CLASS =
  "h-[28px] px-2.5 text-[12.5px] aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

// The strip above a document in Trash, which only its owner can open
// (ADR-0011, decisions 2 and 9): when it goes for good, Restore, and
// Delete forever behind an AlertDialog. A region named "Document in
// Trash", so it is found among the page's landmarks.
//
// Restore draws the page again (router.refresh): the document comes back
// active (or archived), the page's provider — the same one, its key
// holds no Trash state — connects as `isTrashed` turns false, and the
// editor mounts in place of the static text and takes the focus
// (requestTextFocus), since the Restore button that held it is gone.
// Delete forever goes to the
// Documents screen's Trash tab. A failure is a toast with the backend's
// message; one request at a time, both buttons aria-disabled meanwhile.
//
// With a local copy of unsaved changes in this browser (ADR-0014, «Решено
// при согласовании»), which waits for Restore and is then sent, the banner
// also offers Save as a copy: a new document "Copy of <title>", opened at
// once. Its message follows the copy: "Saving a copy…", "Couldn't save the
// copy" (the same button tries again), "This copy can't be saved." with
// Discard changes instead. Restore and Delete forever are aria-disabled
// while the copy is being saved.
//
// The owner's Sign out in this browser (ADR-0014, decision 7) deleted the
// copy and stopped the page (signed-out): the banner says "You signed out
// in another tab." and offers Reload only; Restore and Delete forever would
// go to the sign-in page.
const TrashedDocumentBanner: FC<Properties> = ({
  documentId,
  title,
  deletionLabel,
}) => {
  const router = useRouter();
  const {
    requestTextFocus,
    hasLocalCopy,
    copyStatus,
    saveAsCopy,
    discardLocalChanges,
    collaboration,
    reloadWithoutPrompt,
  } = useDocumentSave();
  const isSignedOut = collaboration?.status === "signed-out";
  const copyMessage =
    copyStatus === "idle" || !hasLocalCopy ? "" : COPY_MESSAGE[copyStatus];
  const [isPending, setIsPending] = useState(false);
  // While the copy is being saved neither Restore (it would apply the
  // records and send them to the room while they are being made a copy) nor
  // Delete forever goes. The other way round, "Save as a copy" waits while
  // Restore or Delete forever is out, and after a restore it stays blocked
  // until `router.refresh()` replaces this banner: the restored provider
  // applies the same records and sends them to the room, so a copy made
  // from them would put the edits into two documents.
  const isBlocked = isPending || copyStatus === "saving";
  const path = getDocumentPath(documentId);

  const onRestore = async (): Promise<void> => {
    if (isBlocked) {
      return;
    }

    setIsPending(true);

    const result = await documentsRestoreAction([documentId], path);

    if (result.status === "error") {
      setIsPending(false);
      toast.error(result.message);

      return;
    }

    toast.success("Document restored");
    requestTextFocus();
    router.refresh();
  };

  const onPurge = async (): Promise<void> => {
    if (isBlocked) {
      return;
    }

    setIsPending(true);

    const result = await documentsPurgeAction([documentId], path);

    if (result.status === "error") {
      setIsPending(false);
      toast.error(result.message);

      return;
    }

    toast.success("Document deleted forever");
    router.push(TRASH_PATH);
  };

  if (isSignedOut) {
    return (
      <section
        aria-label="Document in Trash"
        className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted px-5 py-2.5"
      >
        <p className="text-[13px] text-foreground-700">
          This document is in Trash.{" "}
          <span role="alert">You signed out in another tab.</span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className={BUTTON_CLASS}
            onClick={reloadWithoutPrompt}
          >
            Reload
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Document in Trash"
      className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted px-5 py-2.5"
    >
      <p className="text-[13px] text-foreground-700">
        This document is in Trash. It will be deleted forever on {deletionLabel}
        . <span role="alert">{copyMessage}</span>
      </p>
      <div className="flex shrink-0 items-center gap-2">
        {hasLocalCopy && (copyStatus === "idle" || copyStatus === "error") && (
          <Button
            type="button"
            variant="outline"
            aria-disabled={isPending ? "true" : undefined}
            className={BUTTON_CLASS}
            onClick={() => {
              if (!isPending) {
                saveAsCopy();
              }
            }}
          >
            Save as a copy
          </Button>
        )}
        {hasLocalCopy && copyStatus === "refused" && (
          <Button
            type="button"
            variant="outline"
            className={BUTTON_CLASS}
            onClick={discardLocalChanges}
          >
            Discard changes
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          aria-disabled={isBlocked ? "true" : undefined}
          className={BUTTON_CLASS}
          onClick={() => {
            void onRestore();
          }}
        >
          Restore
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="destructive"
              aria-disabled={isBlocked ? "true" : undefined}
              className={BUTTON_CLASS}
              onClick={(event) => {
                if (isBlocked) {
                  event.preventDefault();
                }
              }}
            >
              Delete forever
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this document forever?</AlertDialogTitle>
              <AlertDialogDescription>
                &ldquo;{title}&rdquo; will be deleted for everyone it&rsquo;s
                shared with. This can&rsquo;t be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  void onPurge();
                }}
              >
                Delete forever
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </section>
  );
};

export { TrashedDocumentBanner };
