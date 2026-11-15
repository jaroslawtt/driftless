"use client";
import {
  DocumentAccess,
  type DocumentSpaceDto,
  type SpaceDto,
} from "@shared/index";
import { useRouter } from "next/navigation";
import { type FC, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { Icon, MoveDocumentsDialog } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import {
  getDocumentPath,
  getMoveMessage,
  isStaleMoveFailure,
  MOVE_STALE_MESSAGES,
} from "~/libs/helpers/helpers";
import { type DocumentPlace } from "~/libs/types/types";
import {
  documentsArchiveAction,
  documentsRestoreAction,
  documentsTrashAction,
  documentsUnarchiveAction,
} from "~/packages/documents/documents";
import { documentsMoveAction } from "~/packages/spaces/spaces";

// The member's and the draft's inert button keeps its old look; only the
// owner's, while a request is out, fades.
const TRIGGER_CLASS = "size-[30px] text-foreground-600";
const PENDING_TRIGGER_CLASS = `${TRIGGER_CLASS} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`;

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

type Properties = {
  // The owner's "Move to…" (ADR-0020): the user's own spaces and where the
  // document lies now. Left out, the menu has no such item.
  place?:
    | {
        spaces: readonly SpaceDto[];
        space: DocumentSpaceDto | null;
        // The title the dialog names the document by.
        title: string;
      }
    | undefined;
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
// "Archived" badge and this menu follow at once. They do not draw the
// page again (router.refresh): on the page that created the document,
// still the /documents/new route, that would render the [id] page in its
// place with a new connection, and nothing else on the page depends on
// the archive. Move to Trash asks nothing — Trash is undone with Restore
// for 30 days (ADR-0011, decision 9; the owner's decision of 2026-10-19).
// It says "Moving to Trash…" and first waits for the room to acknowledge
// this tab's changes (waitForSavedChanges): trashing closes the room with
// 4410, and a change still on its way would be lost. Then it trashes, goes
// to the Documents screen and says "Moved to Trash" with Undo, which
// restores the document. Left for another page while waiting, nothing is
// trashed and the toast goes; left while the trash request is out, the
// document is trashed and the toast says so, but the page the user went
// to stays. A failure is a toast with the backend's message; the page
// stays.
//
// One request at a time: while one is out the button is aria-disabled
// and the menu does not open.
const DocumentOptionsMenu: FC<Properties> = ({ place }) => {
  const router = useRouter();
  const { access, document, isArchived, setArchived, waitForSavedChanges } =
    useDocumentSave();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // The page is still open: a trash that ends after the user left must not
  // move them off the page they went to.
  const isMounted = useRef(false);

  useEffect(() => {
    isMounted.current = true;

    return (): void => {
      isMounted.current = false;
    };
  }, []);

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
  };

  const onTrash = async (): Promise<void> => {
    // One toast, updated in place: "Moving to Trash…", then the outcome.
    const toastId = `trash:${id}`;

    setIsPending(true);
    toast.loading("Moving to Trash…", { id: toastId });

    const isSaved = await waitForSavedChanges();

    if (!isMounted.current) {
      toast.dismiss(toastId);

      return;
    }

    if (!isSaved) {
      setIsPending(false);
      toast.error(UNSAVED_CHANGES_MESSAGE, { id: toastId });

      return;
    }

    const result = await documentsTrashAction([id], path);

    if (result.status === "error") {
      setIsPending(false);
      toast.error(result.message, { id: toastId });

      return;
    }

    toast("Moved to Trash", {
      id: toastId,
      duration: TRASH_TOAST_DURATION,
      action: {
        label: "Undo",
        onClick: () => {
          void undoTrash(id, router.refresh);
        },
      },
    });

    if (isMounted.current) {
      router.push(AppRoute.ROOT);
    }
  };

  // Move to… (ADR-0020): one request, then the page is read again, so the
  // breadcrumb names the new place; "Undo" puts the document back where it
  // was. Only offered on a page drawn for a stored document: on the draft
  // that was just created a refresh would draw the [id] page in its place.
  const previousPlace = {
    spaceId: place?.space?.id ?? null,
    folderId: place?.space?.folder?.id ?? null,
  };

  const undoMove = async (): Promise<void> => {
    const result = await documentsMoveAction([id], previousPlace, path);

    if (result.status === "error") {
      toast.error(result.message);

      return;
    }

    toast.success("Move undone");
    router.refresh();
  };

  const onMove = async (target: DocumentPlace): Promise<void> => {
    if (place === undefined) {
      return;
    }

    setIsPending(true);

    const result = await documentsMoveAction([id], target, path);

    setIsPending(false);
    setIsMoveOpen(false);

    if (result.status === "error") {
      toast.error(
        isStaleMoveFailure(result.reason)
          ? MOVE_STALE_MESSAGES[result.reason]
          : result.message,
      );

      if (isStaleMoveFailure(result.reason)) {
        router.refresh();
      }

      return;
    }

    toast(getMoveMessage(place.spaces, 1, target), {
      duration: TRASH_TOAST_DURATION,
      action: {
        label: "Undo",
        onClick: () => {
          void undoMove();
        },
      },
    });
    router.refresh();
  };

  return (
    <>
      <DropdownMenu
        open={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open && !isPending);
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="outline"
            size="icon"
            aria-label="More options"
            aria-disabled={isPending ? "true" : undefined}
            className={PENDING_TRIGGER_CLASS}
          >
            <Icon name="more" className="size-[15px]" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {place !== undefined && (
            <DropdownMenuItem
              onSelect={() => {
                setIsMoveOpen(true);
              }}
            >
              <Icon name="folder" className="size-4" />
              Move to…
            </DropdownMenuItem>
          )}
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
      {place !== undefined && (
        <MoveDocumentsDialog
          isOpen={isMoveOpen}
          onOpenChange={setIsMoveOpen}
          documents={[{ id, title: place.title, space: place.space }]}
          spaces={place.spaces}
          isPending={isPending}
          onConfirm={(target) => {
            void onMove(target);
          }}
          onCloseAutoFocus={(event) => {
            // The menu item that opened the dialog is gone: focus goes back
            // to the "More options" button.
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        />
      )}
    </>
  );
};

export { DocumentOptionsMenu };
