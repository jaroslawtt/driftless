"use client";
import { type FC, type RefObject } from "react";
import { type DocumentActionTarget } from "../../types/types";
import { returnFocusOnClose } from "../document-actions-provider/document-actions-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/libs/components/ui/ui";

type Properties = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  documents: readonly DocumentActionTarget[];
  onConfirm: () => void;
  // The button that asked: focus goes back to it when the dialog closes.
  // Radix would return it to whatever held focus when the dialog opened,
  // which for a row's menu is a menu item already gone.
  returnFocusTo: RefObject<HTMLElement | null>;
};

// The question before Delete forever (ADR-0011, decision 9; the owner's
// decision of 2026-10-19): Trash has Undo for 30 days, Delete forever has
// none. One document is named, as in the editor's Trash banner; several
// are counted.
const DocumentPurgeDialog: FC<Properties> = ({
  isOpen,
  onOpenChange,
  documents,
  onConfirm,
  returnFocusTo,
}) => {
  const [single] = documents;
  const isSingle = documents.length === 1 && single !== undefined;

  return (
    <AlertDialog open={isOpen} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          returnFocusOnClose(event, returnFocusTo.current);
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isSingle
              ? "Delete this document forever?"
              : `Delete ${documents.length} documents forever?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isSingle ? (
              <>
                &ldquo;{single.title}&rdquo; will be deleted for everyone
                it&rsquo;s shared with. This can&rsquo;t be undone.
              </>
            ) : (
              <>
                They will be deleted for everyone they&rsquo;re shared with.
                This can&rsquo;t be undone.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Delete forever
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export { DocumentPurgeDialog };
