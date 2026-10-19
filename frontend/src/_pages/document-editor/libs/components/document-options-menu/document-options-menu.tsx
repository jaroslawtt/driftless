"use client";
import { DocumentAccess } from "@shared/index";
import { useRouter } from "next/navigation";
import { type FC, useState } from "react";
import { toast } from "sonner";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  documentsArchiveAction,
  documentsRestoreAction,
  documentsTrashAction,
  documentsUnarchiveAction,
} from "~/packages/documents/documents";

const TRIGGER_CLASS =
  "size-[30px] text-foreground-600 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

// How long "Moved to Trash" stays with its Undo.
const TRASH_TOAST_DURATION = 8000;

const UNSAVED_CHANGES_MESSAGE =
  "Your latest changes aren't saved yet. Try again once they are.";

// Undo of Move to Trash, from the toast on the Documents screen: the same
// document back from Trash, and the list drawn again with it.
const undoTrash = async (id: string, refresh: () => void): Promise<void> => {
  const result = await documentsRestoreAction([id], AppRoute.ROOT);

  if (result.status === "error") {
    toast.error(result.message);

    return;
  }

  toast.success("Document restored");
  refresh();
};

const DisabledTrigger: FC = () => {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label="More options"
      aria-disabled="true"
      className={TRIGGER_CLASS}
    >
      <Icon name="more" className="size-[15px]" />
    </Button>
  );
};

// "More options" in the editor's top bar (ADR-0011, decision 9). Only the
// owner archives and moves to Trash, so only the owner's button opens a
// menu: Archive (Unarchive on an archived document) and Move to Trash. A
// member's — and a new document's before its first edit created it —
// stays a button marked aria-disabled, as it was before this menu: a menu
// with no items would offer nothing.
//
// Archive and Unarchive set the provider's archived state, so the
// "Archived" badge and this menu follow at once, and draw the page again
// (router.refresh), so the sidebar's Recent drops or lists the document. Move to Trash asks nothing — Trash is undone with Restore for
// 30 days (ADR-0011, decision 9; the owner's decision of 2026-10-19). It
// first waits for the room to acknowledge this tab's changes
// (waitForSavedChanges): trashing closes the room with 4410, and a change
// still on its way would be lost. Then it trashes, goes to the Documents
// screen and says "Moved to Trash" with Undo, which restores the document.
// A failure is a toast with the backend's message; the page stays.
//
// One request at a time: while one is out the button is aria-disabled
// and the menu does not open.
const DocumentOptionsMenu: FC = () => {
  const router = useRouter();
  const { access, document, isArchived, setArchived, waitForSavedChanges } =
    useDocumentSave();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);

  if (access !== DocumentAccess.OWNER || document === null) {
    return <DisabledTrigger />;
  }

  const { id } = document;
  const path = getDocumentPath(id);

  const onArchiveToggle = async (): Promise<void> => {
    setIsPending(true);

    const result = isArchived
      ? await documentsUnarchiveAction([id], path)
      : await documentsArchiveAction([id], path);

    setIsPending(false);

    if (result.status === "error") {
      toast.error(result.message);

      return;
    }

    setArchived(!isArchived);
    toast.success(isArchived ? "Document unarchived" : "Document archived");
    router.refresh();
  };

  const onTrash = async (): Promise<void> => {
    setIsPending(true);

    if (!(await waitForSavedChanges())) {
      setIsPending(false);
      toast.error(UNSAVED_CHANGES_MESSAGE);

      return;
    }

    const result = await documentsTrashAction([id], path);

    if (result.status === "error") {
      setIsPending(false);
      toast.error(result.message);

      return;
    }

    toast("Moved to Trash", {
      duration: TRASH_TOAST_DURATION,
      action: {
        label: "Undo",
        onClick: () => {
          void undoTrash(id, router.refresh);
        },
      },
    });
    router.push(AppRoute.ROOT);
  };

  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open && !isPending);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="More options"
          aria-disabled={isPending ? "true" : undefined}
          className={TRIGGER_CLASS}
        >
          <Icon name="more" className="size-[15px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem
          onSelect={() => {
            void onArchiveToggle();
          }}
        >
          <Icon name="archive" className="size-4" />
          {isArchived ? "Unarchive" : "Archive"}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            void onTrash();
          }}
        >
          <Icon name="trash" className="size-4" />
          Move to Trash
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { DocumentOptionsMenu };
