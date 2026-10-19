"use client";
import { useRouter } from "next/navigation";
import { type FC, useState } from "react";
import { toast } from "sonner";
import { TRASH_PATH } from "../../constants/constants";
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
const TrashedDocumentBanner: FC<Properties> = ({
  documentId,
  title,
  deletionLabel,
}) => {
  const router = useRouter();
  const { requestTextFocus } = useDocumentSave();
  const [isPending, setIsPending] = useState(false);
  const path = getDocumentPath(documentId);

  const onRestore = async (): Promise<void> => {
    if (isPending) {
      return;
    }

    setIsPending(true);

    const result = await documentsRestoreAction([documentId], path);

    setIsPending(false);

    if (result.status === "error") {
      toast.error(result.message);

      return;
    }

    toast.success("Document restored");
    requestTextFocus();
    router.refresh();
  };

  const onPurge = async (): Promise<void> => {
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

  return (
    <section
      aria-label="Document in Trash"
      className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted px-5 py-2.5"
    >
      <p className="text-[13px] text-foreground-700">
        This document is in Trash. It will be deleted forever on {deletionLabel}
        .
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="outline"
          aria-disabled={isPending ? "true" : undefined}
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
              aria-disabled={isPending ? "true" : undefined}
              className={BUTTON_CLASS}
              onClick={(event) => {
                if (isPending) {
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
