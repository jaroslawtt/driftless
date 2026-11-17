"use client";
import {
  type FC,
  type FormEvent,
  type PropsWithChildren,
  startTransition,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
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
import { settleWithin } from "~/libs/helpers/helpers";
import {
  countLocalCopiesOfUser,
  deleteLastUser,
  deleteLocalCopiesOfUser,
  isLocalCopyStorageAvailable,
  readLastUser,
} from "~/libs/packages/local-copies/local-copies";
import { eraseOfflineSession } from "~/libs/packages/offline-snapshots/offline-snapshots";
import { type SessionUserResult } from "~/libs/types/types";

// How long Sign out waits for each step — the session check, a read or a
// delete of the local copies: a backend or an IndexedDB that never answers
// must not keep the user signed in. The steps run in three rounds (the
// session check with the meta read, the count, the two deletes), so
// Sign out goes at most 4.5 s after the click, besides the time the
// dialog stays open.
const SIGN_OUT_LOCAL_COPIES_TIMEOUT = 1500;

const SESSION_UNAVAILABLE = { status: "unavailable" } as const;

// A toast stays across the navigation to /sign-in: the Toaster lives in the
// root layout.
const NOTICE_DURATION = 10_000;

type Properties = PropsWithChildren<{
  // The sign-out server action.
  action: () => Promise<void>;
  // Who the session cookie belongs to (userSessionAction): Sign out deletes
  // that user's local copies, the one it signs out.
  sessionUserAction: () => Promise<SessionUserResult>;
  // The user the page was drawn for, whose copies Sign out deletes when the
  // session check cannot tell; null on the error page, which has no user
  // and then takes the last signed-in user the local copies' meta store
  // names.
  userId: null | string;
  className?: string;
}>;

// Whose copies the dialog warns about: the email whenever the user is not
// the page's own — the session's user on a page drawn for another, or the
// meta store's on the error page.
type Warning = { userId: string; email: null | string; count: number };

const getDocumentCount = (count: number): string => {
  return count === 1 ? "1 document" : `${String(count)} documents`;
};

// The sign-out form with the local copies' warning (ADR-0014, decision 7).
// Before the form goes, the server says whose session this is
// (sessionUserAction, GET /auth/me): a tab may show a page drawn for user X
// while Y signed in since in another tab, and Sign out ends Y's session, so
// it is Y's copies it deletes, never X's, never both. When the server
// cannot tell (no cookie, a 401, the backend down) or does not answer
// within SIGN_OUT_LOCAL_COPIES_TIMEOUT, the user is the page's, or on the
// error page the meta store's. Then that user's copies are counted. With some, an
// AlertDialog warns that their unsent changes will be deleted from this
// browser; "Sign out anyway" tells this user's pages in every tab to stop
// writing and delete their records, deletes every record of the user, and
// only then submits the form: after the action's redirect the page runs
// nothing more. Without copies the form goes at once (the other tabs are
// told all the same: a record still waiting for its second would otherwise
// be written after Sign out).
//
// IndexedDB that is missing changes nothing: no copy can exist. One that
// fails or does not answer within SIGN_OUT_LOCAL_COPIES_TIMEOUT never
// blocks Sign out: the form goes, and a toast says the copies were not
// deleted, so a user on a shared computer knows they stay.
//
// Without JavaScript (the error page's form submitted before hydration)
// the form goes as it is and deletes nothing.
const SignOutForm: FC<Properties> = ({
  action,
  sessionUserAction,
  userId,
  className,
  children,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  // The next submit is ours, after the check: React runs the action.
  const isAllowed = useRef(false);
  // A check or a deletion is out: another submit waits for it.
  const isBusy = useRef(false);
  const [warning, setWarning] = useState<Warning | null>(null);
  // Kept apart from the warning, so the text stays while the dialog closes.
  const [isWarningOpen, setWarningOpen] = useState(false);

  const submit = (): void => {
    const form = formRef.current;

    // The menu holding the form closed while the copies were deleted: the
    // action runs without it.
    if (form === null || !form.isConnected) {
      startTransition(action);

      return;
    }

    isAllowed.current = true;
    form.requestSubmit();
  };

  // The records and `meta.lastUser` go in two operations at once: a failed
  // records' delete (which deletes the entry too) still leaves no email of
  // the user behind. Without copies only the entry counts.
  // The offline snapshots and the session marker's copy go with them, in
  // parallel and under the same timeout (ADR-0023, decision 3); they raise
  // no warning of their own, since they hold nothing unsent.
  const signOut = async (
    target: string,
    { isWarned }: { isWarned: boolean },
  ): Promise<void> => {
    const [, isDeleted, isLastUserDeleted] = await Promise.all([
      settleWithin(eraseOfflineSession(target), SIGN_OUT_LOCAL_COPIES_TIMEOUT),
      settleWithin(
        deleteLocalCopiesOfUser(target),
        SIGN_OUT_LOCAL_COPIES_TIMEOUT,
      ),
      settleWithin(deleteLastUser(target), SIGN_OUT_LOCAL_COPIES_TIMEOUT),
    ]);
    const isFailed = isWarned
      ? isDeleted !== true
      : isDeleted !== true && isLastUserDeleted !== true;

    if (isFailed) {
      toast.error("Unsent changes couldn't be deleted from this browser", {
        description: "Sign in and sign out again to delete them.",
        duration: NOTICE_DURATION,
      });
    }

    submit();
  };

  const notChecked = (): void => {
    toast.error("Couldn't check this browser for unsent changes", {
      description: "Any that are here were not deleted.",
      duration: NOTICE_DURATION,
    });
    submit();
  };

  const check = async (): Promise<void> => {
    if (!isLocalCopyStorageAvailable()) {
      submit();

      return;
    }

    // Both at once: neither waits for the other's cap.
    const session = settleWithin(
      sessionUserAction().catch(() => SESSION_UNAVAILABLE),
      SIGN_OUT_LOCAL_COPIES_TIMEOUT,
    );
    // Read only on the error page, which has no user of its own.
    const lastUserRead =
      userId === null
        ? settleWithin(readLastUser(), SIGN_OUT_LOCAL_COPIES_TIMEOUT)
        : Promise.resolve(null);
    const sessionUser = await session;
    let user: Pick<Warning, "email" | "userId">;

    if (sessionUser !== null && sessionUser.status === "success") {
      user = {
        userId: sessionUser.userId,
        email: sessionUser.userId === userId ? null : sessionUser.email,
      };
    } else if (userId !== null) {
      user = { userId, email: null };
    } else {
      const lastUser = await lastUserRead;

      if (lastUser === null) {
        notChecked();

        return;
      }

      // Nobody signed in here with JavaScript: nothing to delete.
      if (lastUser.user === null) {
        submit();

        return;
      }

      user = lastUser.user;
    }

    const count = await settleWithin(
      countLocalCopiesOfUser(user.userId),
      SIGN_OUT_LOCAL_COPIES_TIMEOUT,
    );

    if (count === null) {
      notChecked();

      return;
    }

    if (count === 0) {
      await signOut(user.userId, { isWarned: false });

      return;
    }

    setWarning({ ...user, count });
    setWarningOpen(true);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    if (isAllowed.current) {
      isAllowed.current = false;

      return;
    }

    event.preventDefault();

    if (isBusy.current) {
      return;
    }

    isBusy.current = true;
    void check().finally(() => {
      isBusy.current = false;
    });
  };

  const onConfirm = (): void => {
    if (warning === null || isBusy.current) {
      return;
    }

    isBusy.current = true;
    void signOut(warning.userId, { isWarned: true }).finally(() => {
      isBusy.current = false;
    });
  };

  return (
    <>
      <form
        ref={formRef}
        action={action}
        className={className}
        onSubmit={onSubmit}
      >
        {children}
      </form>
      <AlertDialog open={isWarningOpen} onOpenChange={setWarningOpen}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // The dialog has no trigger: focus goes back to Sign out.
            event.preventDefault();
            formRef.current
              ?.querySelector<HTMLElement>("[type=submit]")
              ?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              Sign out and delete unsaved changes?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {warning === null || warning.email === null
                ? `Changes in ${getDocumentCount(warning?.count ?? 0)} haven't reached the server yet. Signing out deletes them from this browser.`
                : `Unsaved changes of ${warning.email} in ${getDocumentCount(warning.count)} will be deleted from this browser.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onConfirm}>
              Sign out anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export { SignOutForm };
