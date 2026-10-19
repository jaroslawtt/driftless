"use client";
import { useRouter } from "next/navigation";
import {
  createContext,
  type FC,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { DOCUMENTS_HEADING_ID } from "../../constants/constants";
import {
  type DocumentAction,
  type DocumentActionTarget,
} from "../../types/types";
import {
  type DocumentLifecycleActionResult,
  documentsArchiveAction,
  documentsPurgeAction,
  documentsRestoreAction,
  documentsTrashAction,
  documentsUnarchiveAction,
} from "~/packages/documents/documents";

type LifecycleFailure = Extract<
  DocumentLifecycleActionResult,
  { status: "error" }
>["reason"];

const REQUESTS = {
  archive: documentsArchiveAction,
  unarchive: documentsUnarchiveAction,
  trash: documentsTrashAction,
  restore: documentsRestoreAction,
  purge: documentsPurgeAction,
} satisfies Record<
  DocumentAction,
  (ids: string[], next?: string) => Promise<DocumentLifecycleActionResult>
>;

// "Document archived" for one document, "3 documents archived" for more.
// One document moved to Trash says "Moved to Trash", as the editor's menu
// does.
const SINGLE_SUCCESS_MESSAGES = {
  archive: "Document archived",
  unarchive: "Document unarchived",
  trash: "Moved to Trash",
  restore: "Document restored",
  purge: "Document deleted forever",
} as const satisfies Record<DocumentAction, string>;

const BULK_SUCCESS_MESSAGES = {
  archive: "archived",
  unarchive: "unarchived",
  trash: "moved to Trash",
  restore: "restored",
  purge: "deleted forever",
} as const satisfies Record<DocumentAction, string>;

// A refusal of several documents names none of them: the backend refuses
// the whole request for the first id it cannot take and writes nothing
// (ADR-0011, decision 5). One document gets the backend's own message.
// These three mean the list on screen is out of date, so it is read again.
const BULK_FAILURE_MESSAGES = {
  "not-found":
    "Some of the selected documents no longer exist. Nothing was changed.",
  forbidden:
    "Only the owner can do this with some of the selected documents. Nothing was changed.",
  conflict:
    "Some of the selected documents were moved to or from Trash elsewhere. Nothing was changed.",
} as const satisfies Partial<Record<LifecycleFailure, string>>;

// How long "Moved to Trash" stays with its Undo, as in the editor.
const TRASH_TOAST_DURATION = 8000;

const isStaleListFailure = (
  reason: LifecycleFailure,
): reason is keyof typeof BULK_FAILURE_MESSAGES => {
  return reason in BULK_FAILURE_MESSAGES;
};

// Focus held by the control an action came from, or lost with it, goes
// to the screen's heading; focus the user took elsewhere stays there.
const moveFocusFrom = (origin: HTMLElement | null): void => {
  const { activeElement, body } = globalThis.document;

  if (
    activeElement === null ||
    activeElement === body ||
    origin?.contains(activeElement) === true
  ) {
    globalThis.document.getElementById(DOCUMENTS_HEADING_ID)?.focus();
  }
};

const getSuccessMessage = (action: DocumentAction, count: number): string => {
  return count === 1
    ? SINGLE_SUCCESS_MESSAGES[action]
    : `${count} documents ${BULK_SUCCESS_MESSAGES[action]}`;
};

type RunActionOptions = {
  action: DocumentAction;
  documents: readonly DocumentActionTarget[];
  // The control the action was called from: the row's "…" button or the
  // selection bar. The rows leave the list on success and take it along,
  // so focus held there moves to the screen's heading.
  origin: HTMLElement | null;
};

type DocumentActionsContextValue = {
  // A request is out, or the list it changed is being read again.
  isPending: boolean;
  // Resolves to whether the backend took it.
  runAction: (options: RunActionOptions) => Promise<boolean>;
};

const DocumentActionsContext =
  createContext<DocumentActionsContextValue | null>(null);

type Properties = {
  // The Documents URL on screen, where a rejected session returns after
  // sign-in.
  path: string;
  children: ReactNode;
};

// The archive and Trash actions of the Documents screen (ADR-0011,
// decision 9) for a row's "…" menu and the selection bar: one request
// for all the documents (the routes take up to BULK_IDS_MAX ids; a
// selection never exceeds a table page, DOCUMENTS_PAGE_SIZE), then
// router.refresh() to read the list again. One request at a time on the
// whole screen: while one is out, or its refresh is drawing, `isPending`
// holds every menu and the bar, which mark themselves aria-disabled.
//
// Success is a toast; "Moved to Trash" stays 8 s with Undo, which
// restores every document it moved and reads the list again. A refusal
// is a toast too (sonner's region is announced), and the selection and
// focus stay, so the user can try again; a 404, 403 or 409 also reads
// the list again, since it no longer matches the backend.
const DocumentActionsProvider: FC<Properties> = ({ path, children }) => {
  const router = useRouter();
  const [isRequesting, setIsRequesting] = useState(false);
  const [isRefreshing, startTransition] = useTransition();
  // Set at once, not on the next render: a second click in the same tick
  // must not send a second request.
  const isRequestOut = useRef(false);

  const refresh = useCallback((): void => {
    startTransition(() => {
      router.refresh();
    });
  }, [router]);

  const undoTrash = useCallback(
    async (ids: string[]): Promise<void> => {
      const result = await documentsRestoreAction(ids, path);

      if (result.status === "error") {
        toast.error(result.message);

        return;
      }

      toast.success(getSuccessMessage("restore", ids.length));
      refresh();
    },
    [path, refresh],
  );

  const runAction = useCallback(
    async ({
      action,
      documents,
      origin,
    }: RunActionOptions): Promise<boolean> => {
      if (isRequestOut.current) {
        return false;
      }

      const ids = documents.map(({ id }) => id);

      isRequestOut.current = true;
      setIsRequesting(true);

      const result = await REQUESTS[action](ids, path);

      isRequestOut.current = false;
      setIsRequesting(false);

      if (result.status === "error") {
        const { reason, message } = result;

        if (!isStaleListFailure(reason)) {
          toast.error(message);

          return false;
        }

        toast.error(ids.length > 1 ? BULK_FAILURE_MESSAGES[reason] : message);
        refresh();

        return false;
      }

      const message = getSuccessMessage(action, ids.length);

      if (action === "trash") {
        toast(message, {
          duration: TRASH_TOAST_DURATION,
          action: {
            label: "Undo",
            onClick: () => {
              void undoTrash(ids);
            },
          },
        });
      } else {
        toast.success(message);
      }

      // A task later: a menu or dialog that just closed puts focus back on
      // its button in a task of its own (Radix's FocusScope), which would
      // otherwise land after this.
      setTimeout(() => {
        moveFocusFrom(origin);
      }, 0);
      refresh();

      return true;
    },
    [path, refresh, undoTrash],
  );

  const value = useMemo(
    () => ({ isPending: isRequesting || isRefreshing, runAction }),
    [isRequesting, isRefreshing, runAction],
  );

  return (
    <DocumentActionsContext value={value}>{children}</DocumentActionsContext>
  );
};

const useDocumentActions = (): DocumentActionsContextValue => {
  const value = useContext(DocumentActionsContext);

  if (value === null) {
    throw new Error(
      "useDocumentActions must be used inside DocumentActionsProvider",
    );
  }

  return value;
};

export { DocumentActionsProvider, useDocumentActions };
