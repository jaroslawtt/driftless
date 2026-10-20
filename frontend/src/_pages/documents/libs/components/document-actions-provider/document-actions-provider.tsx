"use client";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  createContext,
  type FC,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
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
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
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

// How long a request to move focus to the heading outlives the action
// that made it: long enough for the list to be read again and, past the
// last page, for the redirect to draw the page before it.
const FOCUS_REQUEST_LIFETIME = 5000;

// Where focus goes once an action is over and the list is drawn again.
// `origins` are the controls the action came from (the row's "…" button
// and its menu, the selection bar): focus still on them, or lost (on the
// body), moves to the heading; focus the user took elsewhere stays.
// Module state, not a ref: past the last page the refresh redirects, and
// the page — this provider included — is drawn anew, so the request must
// outlive the provider that made it.
type FocusRequest = {
  origins: readonly (HTMLElement | null)[];
  expiresAt: number;
};

let focusRequest: FocusRequest | null = null;

const requestHeadingFocus = (
  origins: readonly (HTMLElement | null)[],
): void => {
  focusRequest = {
    origins,
    expiresAt: performance.now() + FOCUS_REQUEST_LIFETIME,
  };
};

const focusDocumentsHeading = (): void => {
  globalThis.document.getElementById(DOCUMENTS_HEADING_ID)?.focus();
};

// For a menu or dialog closing (Radix's onCloseAutoFocus, after the
// closing animation): focus goes back to the button it came from, unless
// something took it meanwhile — an action that moved it to the heading,
// or the user. A button the refreshed list removed gives it to the
// heading instead.
const returnFocusOnClose = (event: Event, button: HTMLElement | null): void => {
  event.preventDefault();

  const { activeElement, body } = globalThis.document;

  if (activeElement !== null && activeElement !== body) {
    return;
  }

  if (button?.isConnected === true) {
    button.focus();
  } else {
    focusDocumentsHeading();
  }
};

const applyFocusRequest = (): void => {
  if (focusRequest === null || performance.now() > focusRequest.expiresAt) {
    focusRequest = null;

    return;
  }

  const { activeElement, body } = globalThis.document;

  if (
    activeElement === null ||
    activeElement === body ||
    focusRequest.origins.some((origin) => origin?.contains(activeElement))
  ) {
    focusDocumentsHeading();
  }
};

// One server action call. A call that throws (the server unreachable, a
// 500 from the action itself) is the generic error, not an unhandled
// rejection; Next's own navigation errors (a redirect) go through.
const sendLifecycleRequest = async (
  send: () => Promise<DocumentLifecycleActionResult>,
): Promise<DocumentLifecycleActionResult> => {
  try {
    return await send();
  } catch (error) {
    unstable_rethrow(error);

    return { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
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
  // The controls the action was called from: the row's "…" button and its
  // menu, or the selection bar. The rows leave the list on success and
  // take them along, so focus held there moves to the screen's heading.
  origins: readonly (HTMLElement | null)[];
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
// whole screen, Undo included: while one is out, or its refresh is
// drawing, `isPending` holds every menu and the bar, which mark
// themselves aria-disabled. A request that throws (the server action
// unreachable) is the generic error and frees the screen.
//
// Success is a toast; "Moved to Trash" stays 8 s with Undo, which
// restores every document it moved and reads the list again (pressed
// while another request is out, it does nothing and the toast stays). A
// refusal is a toast too (sonner's region is announced), and the
// selection and focus stay, so the user can try again; a 404, 403 or 409
// also reads the list again, since it no longer matches the backend.
//
// Focus: once the list is drawn again (`isPending` back to false, or the
// page drawn anew after a redirect), focus still on the controls an
// action came from, or lost with them, moves to the heading; so does
// focus lost when a refusal's refresh removed its row, or when Undo's
// toast closed. Not before: a row's menu returns focus to its button
// after its closing animation, which may end after the request.
const DocumentActionsProvider: FC<Properties> = ({ path, children }) => {
  const router = useRouter();
  const [isRequesting, setIsRequesting] = useState(false);
  const [isRefreshing, startTransition] = useTransition();
  const isPending = isRequesting || isRefreshing;
  // Set at once, not on the next render: a second click in the same tick
  // must not send a second request.
  const isRequestOut = useRef(false);

  // On mount too: past the last page the refresh redirects, and the page
  // drawn anew needs the focus the old one was asked for.
  useEffect(() => {
    if (!isPending) {
      applyFocusRequest();
    }
  }, [isPending]);

  const refresh = useCallback((): void => {
    startTransition(() => {
      router.refresh();
    });
  }, [router]);

  // Runs a request and what follows it (toasts, refresh, focus request)
  // as the screen's one request, or nothing (`null`) while another is out.
  // Everything runs before the screen is freed, so the refresh is already
  // pending when the request is over.
  const runExclusive = useCallback(
    async <T,>(task: () => Promise<T>): Promise<T | null> => {
      if (isRequestOut.current) {
        return null;
      }

      isRequestOut.current = true;
      focusRequest = null;
      setIsRequesting(true);

      try {
        return await task();
      } finally {
        isRequestOut.current = false;
        setIsRequesting(false);
      }
    },
    [],
  );

  const undoTrash = useCallback(
    async (ids: string[]): Promise<void> => {
      await runExclusive(async () => {
        const result = await sendLifecycleRequest(() =>
          documentsRestoreAction(ids, path),
        );

        // The toast that held focus is gone.
        requestHeadingFocus([]);

        if (result.status === "error") {
          toast.error(result.message);

          return;
        }

        toast.success(getSuccessMessage("restore", ids.length));
        refresh();
      });
    },
    [path, refresh, runExclusive],
  );

  const runAction = useCallback(
    async ({
      action,
      documents,
      origins,
    }: RunActionOptions): Promise<boolean> => {
      const ids = documents.map(({ id }) => id);

      const isDone = await runExclusive(async () => {
        const result = await sendLifecycleRequest(() =>
          REQUESTS[action](ids, path),
        );

        if (result.status === "error") {
          const { reason, message } = result;

          if (!isStaleListFailure(reason)) {
            toast.error(message);

            return false;
          }

          toast.error(ids.length > 1 ? BULK_FAILURE_MESSAGES[reason] : message);
          // The row may leave with the refresh, and focus with it.
          requestHeadingFocus([]);
          refresh();

          return false;
        }

        const message = getSuccessMessage(action, ids.length);

        if (action === "trash") {
          toast(message, {
            duration: TRASH_TOAST_DURATION,
            action: {
              label: "Undo",
              onClick: (event: MouseEvent<HTMLButtonElement>) => {
                // Another request is out: keep the toast, so Undo can be
                // pressed again once it is over.
                if (isRequestOut.current) {
                  event.preventDefault();

                  return;
                }

                void undoTrash(ids);
              },
            },
          });
        } else {
          toast.success(message);
        }

        requestHeadingFocus(origins);
        refresh();

        return true;
      });

      return isDone ?? false;
    },
    [path, refresh, runExclusive, undoTrash],
  );

  const value = useMemo(
    () => ({ isPending, runAction }),
    [isPending, runAction],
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

export { DocumentActionsProvider, returnFocusOnClose, useDocumentActions };
