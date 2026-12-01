"use client";
import { type DocumentVersionMetadataDto } from "@shared/index";
import { type FC, useCallback, useEffect, useRef, useState } from "react";
import {
  formatDocumentVersionDate,
  getDocumentVersionTitle,
} from "../../helpers/helpers";
import {
  type RestoreOutcome,
  type RestorePreparation,
} from "../../hooks/use-document-version-history.hook";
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

type Failure = Extract<RestoreOutcome, { status: "error" }>["reason"];

// What the owner is told when the server refuses (ADR-0017, decision 5).
// The `retry` of a refusal says what the next press does: `prepare` starts
// from a fresh preparation and a new decision (never a blind repeat of the
// replacement), `same` repeats the confirmation with the same operation id
// (the outcome of the first call is unknown), `none` leaves only Close.
const FAILURES = {
  stale: {
    retry: "prepare",
    message:
      "The document changed, or this confirmation expired, so nothing was replaced. Check the current document again before you restore.",
  },
  "operation-conflict": {
    retry: "prepare",
    message:
      "This confirmation can't be used again, so nothing was replaced. Check the current document again before you restore.",
  },
  unreachable: {
    retry: "same",
    message:
      "The restore may or may not have gone through. Try again: the same confirmation is used, so the document is replaced at most once.",
  },
  error: {
    retry: "same",
    message:
      "The restore may or may not have gone through. Try again: the same confirmation is used, so the document is replaced at most once.",
  },
  disabled: {
    retry: "none",
    message: "Restoring a version isn't available on this server right now.",
  },
  inactive: {
    retry: "none",
    message: "Unarchive the document before you restore a version.",
  },
  incompatible: {
    retry: "none",
    message:
      "This version was written by another version of the editor and can't be restored.",
  },
  limit: {
    retry: "none",
    message:
      "There is no room to keep the current document first. Delete a named or before-restore version in the history to free space, then try again.",
  },
  forbidden: {
    retry: "none",
    message: "Only the owner can restore a version.",
  },
  "not-found": {
    retry: "none",
    message: "This version is no longer available.",
  },
  invalid: {
    retry: "none",
    message: "This version can't be restored.",
  },
  reserved: {
    retry: "none",
    message: "This version is held by an unfinished restore. Try again later.",
  },
} as const satisfies Record<
  Failure,
  { retry: "none" | "prepare" | "same"; message: string }
>;

const PREPARE_FAILURES = {
  unsaved:
    "Your latest changes aren't saved yet. Wait for “Saved” in the top bar, then check again.",
  error: "Couldn't check the document. Try again.",
  unreachable: "Couldn't check the document. Try again.",
} as const;

type Step =
  | { status: "preparing" }
  // Step 1 answered: the owner may confirm. `operationId` is made with the
  // preparation, once per decision, and kept for a retry of the same
  // confirmation.
  | { status: "ready"; token: string; title: string; operationId: string }
  | { status: "restoring"; token: string; title: string; operationId: string }
  // The preparation failed in a way a new try may get past.
  | { status: "prepare-failed"; message: string }
  // The restore was refused: `retry` says what comes next.
  | {
      status: "failed";
      message: string;
      retry: "none" | "prepare" | "same";
      confirmation: null | {
        token: string;
        title: string;
        operationId: string;
      };
    }
  | { status: "already-current" }
  | { status: "restored" };

type Properties = {
  // The version asked about; null keeps the dialog closed.
  version: DocumentVersionMetadataDto | null;
  onClose: () => void;
  // Step 1: waits for this tab's changes to be acknowledged, then asks the
  // server for the token (the panel composes both).
  onPrepare: () => Promise<RestorePreparation>;
  // Step 2: the confirmation. The operation id is the caller's to keep.
  onRestore: (
    versionId: string,
    confirmation: { token: string; operationId: string },
  ) => Promise<RestoreOutcome>;
  // The server replaced the document: the page starts over on the new
  // generation (nothing of its old Y.Doc or Undo history is kept).
  onRestored: () => void;
  // Told when a replacement is out or done (true) and when it was refused
  // (false): the panel stays mounted meanwhile, since the replacement's own
  // 4411 may arrive before its answer.
  onLockedChange?: (isLocked: boolean) => void;
};

type ContentProperties = Omit<
  Properties,
  "onClose" | "onLockedChange" | "version"
> & {
  version: DocumentVersionMetadataDto;
  // Told true while the replacement is out or done: the dialog may not
  // close then (Escape included), since that would hide its outcome.
  setLocked: (isLocked: boolean) => void;
};

const RestoreContent: FC<ContentProperties> = ({
  version,
  onPrepare,
  onRestore,
  onRestored,
  setLocked,
}) => {
  const [step, setStep] = useState<Step>({ status: "preparing" });
  // Counts every preparation and every confirmation: an answer that is not
  // the latest one's (the dialog closed, a new check started) is dropped.
  const attempt = useRef(0);
  const isPending = useRef(true);
  const isMounted = useRef(true);

  // The latest callbacks, read when a call starts: the first preparation
  // runs once per opening, whatever the panel renders meanwhile.
  const latestPrepare = useRef(onPrepare);

  useEffect(() => {
    latestPrepare.current = onPrepare;
  });

  // A dialog that goes while its confirmation is out (the panel unmounted:
  // the page ended, the document went away) lets go of the lock, so the
  // provider's isRestoreConfirming does not outlive it. Not after
  // `restored`: the answer's reload is under way and the page must not
  // reload by itself on top of it.
  const latestSetLocked = useRef(setLocked);
  const isRestored = useRef(false);

  useEffect(() => {
    latestSetLocked.current = setLocked;
  });

  useEffect(() => {
    return (): void => {
      if (!isRestored.current) {
        latestSetLocked.current(false);
      }
    };
  }, []);

  const prepare = useCallback(async (): Promise<void> => {
    attempt.current += 1;
    isPending.current = true;

    const mine = attempt.current;
    const result = await latestPrepare.current();

    if (!isMounted.current || mine !== attempt.current) {
      return;
    }

    isPending.current = false;

    if (result.status === "ready") {
      setStep({
        status: "ready",
        token: result.token,
        title: result.title,
        operationId: crypto.randomUUID(),
      });

      return;
    }

    // The page ended while waiting: the panel closed this dialog.
    if (result.reason === "final") {
      return;
    }

    if (result.reason === "unsaved") {
      setStep({
        status: "prepare-failed",
        message: PREPARE_FAILURES.unsaved,
      });
    } else if (result.reason === "error" || result.reason === "unreachable") {
      setStep({
        status: "prepare-failed",
        message: PREPARE_FAILURES[result.reason],
      });
    } else {
      setStep({
        status: "failed",
        message: FAILURES[result.reason].message,
        retry: "none",
        confirmation: null,
      });
    }
  }, []);

  useEffect(() => {
    isMounted.current = true;
    void prepare();

    return (): void => {
      isMounted.current = false;
    };
  }, [prepare]);

  const confirm = async (confirmation: {
    token: string;
    title: string;
    operationId: string;
  }): Promise<void> => {
    if (isPending.current) {
      return;
    }

    isPending.current = true;
    setLocked(true);
    attempt.current += 1;

    const mine = attempt.current;

    setStep({
      status: "restoring",
      token: confirmation.token,
      title: confirmation.title,
      operationId: confirmation.operationId,
    });

    const result = await onRestore(version.id, {
      token: confirmation.token,
      operationId: confirmation.operationId,
    });

    if (!isMounted.current || mine !== attempt.current) {
      return;
    }

    isPending.current = false;

    if (result.status !== "restored") {
      setLocked(false);
    }

    if (result.status === "restored") {
      isPending.current = true;
      isRestored.current = true;
      setStep({ status: "restored" });
      onRestored();
    } else if (result.status === "already-current") {
      setStep({ status: "already-current" });
    } else {
      const failure = FAILURES[result.reason];

      setStep({
        status: "failed",
        message: failure.message,
        retry: failure.retry,
        confirmation: failure.retry === "same" ? confirmation : null,
      });
    }
  };

  const isBusy =
    step.status === "preparing" ||
    step.status === "restoring" ||
    step.status === "restored";
  const documentName =
    step.status === "ready" || step.status === "restoring"
      ? `“${step.title}”`
      : "the current document";

  const handleAction = (): void => {
    if (step.status === "ready") {
      void confirm({
        token: step.token,
        title: step.title,
        operationId: step.operationId,
      });
    } else if (step.status === "failed" && step.confirmation !== null) {
      void confirm(step.confirmation);
    } else if (
      step.status === "prepare-failed" ||
      (step.status === "failed" && step.retry === "prepare")
    ) {
      setStep({ status: "preparing" });
      void prepare();
    }
  };

  const actionLabel =
    step.status === "ready"
      ? "Restore this version"
      : step.status === "restoring"
        ? "Restoring…"
        : step.status === "preparing"
          ? "Checking…"
          : step.status === "restored"
            ? "Restored"
            : step.status === "prepare-failed" ||
                (step.status === "failed" && step.retry === "prepare")
              ? "Check again"
              : step.status === "failed" && step.retry === "same"
                ? "Try again"
                : null;

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Restore this version?</AlertDialogTitle>
        <AlertDialogDescription>
          {`Replace ${documentName} with “${getDocumentVersionTitle(version)}” from ${formatDocumentVersionDate(version.createdAt)}.`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-foreground-600">
        <li>
          The document as it is now is kept first as a version named “Before
          restore”, so you can go back to it.
        </li>
        <li>
          Everyone who has it open is disconnected and has to reload. Changes
          they made that haven&apos;t reached the server are kept in their
          browser, where they can save them as a copy or discard them.
        </li>
        <li>Undo history in open pages ends with the replacement.</li>
        <li>Comments on text that changes will be shown as detached.</li>
      </ul>
      <p role="status" className="min-h-4 text-[12.5px] text-foreground-600">
        {step.status === "preparing"
          ? "Checking the current document…"
          : step.status === "restoring"
            ? "Restoring…"
            : step.status === "restored"
              ? "Restored. Opening the document again…"
              : step.status === "already-current"
                ? "This version is already the current document. Nothing was changed."
                : ""}
      </p>
      <p role="alert" className="min-h-4 text-[12.5px] text-destructive">
        {step.status === "prepare-failed" || step.status === "failed"
          ? step.message
          : ""}
      </p>
      <AlertDialogFooter>
        <AlertDialogCancel
          aria-disabled={
            step.status === "restoring" || step.status === "restored"
          }
        >
          {step.status === "already-current" ||
          (step.status === "failed" && step.retry === "none")
            ? "Close"
            : "Cancel"}
        </AlertDialogCancel>
        {actionLabel !== null && (
          <AlertDialogAction
            variant="destructive"
            aria-disabled={isBusy}
            onClick={(event) => {
              // Radix closes an AlertDialog on any action: stay open until
              // the server has answered.
              event.preventDefault();

              if (!isBusy) {
                handleAction();
              }
            }}
          >
            {actionLabel}
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </>
  );
};

// The owner's confirmation before a version replaces the document
// (ADR-0017, decisions 4 and 5; ticket version-history/06). Opening it asks
// the server to prepare (step 1: the current state and an expiring token);
// confirming sends the token and an operation id (step 2). Nothing is shown
// as restored before the server's own result. The decision is explicit: the
// dialog names the version and the document, and says what happens to the
// current text and to the people editing it. While a call is out the action
// is disabled and Close is ignored. A stale confirmation or a reused
// operation id asks for a fresh preparation and a new decision; an unknown
// outcome (the backend was not reached) retries the same confirmation with
// the same operation id, so the document is replaced at most once.
const DocumentVersionRestoreDialog: FC<Properties> = ({
  version,
  onClose,
  onLockedChange,
  ...rest
}) => {
  const lockRef = useRef(false);

  return (
    <AlertDialog
      open={version !== null}
      onOpenChange={(next) => {
        if (!next && !lockRef.current) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        {version !== null && (
          <RestoreContent
            key={version.id}
            version={version}
            setLocked={(isLocked) => {
              lockRef.current = isLocked;
              onLockedChange?.(isLocked);
            }}
            {...rest}
          />
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
};

export { DocumentVersionRestoreDialog };
