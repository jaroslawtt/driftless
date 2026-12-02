"use client";
import {
  AccountMessage,
  type AccountDeletionSummaryResponseDto,
  UserValidationMessage,
} from "@shared/index";
import { useRouter } from "next/navigation";
import { type FC, type FormEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { PASSWORD_SECTION_ID } from "../../constants/constants";
import { eraseDeletedAccountData } from "../../helpers/helpers";
import { SettingsRow } from "../settings-row/settings-row";
import {
  ExportDocumentsDialog,
  PasswordInput,
} from "~/libs/components/components";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { settleWithin } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  countLocalCopiesOfUser,
  isLocalCopyStorageAvailable,
} from "~/libs/packages/local-copies/local-copies";
import {
  type AccountDeletionRefusal,
  type AccountDeletionResult,
  type AccountDeletionStatus,
  accountDeleteAction,
  accountDeletionStatusAction,
  accountDeletionSummaryAction,
} from "~/packages/users/users";

// The local copies' count waits at most this long (as Sign out's).
const LOCAL_COPIES_COUNT_TIMEOUT = 1500;

const SET_PASSWORD_FIRST_MESSAGE =
  "Set a password first to delete your account";

const SIGNED_OUT_PATH = `${AppRoute.SIGN_IN}?status=account-deleted`;

const UNKNOWN_MESSAGE =
  "Couldn't tell whether the account was deleted. Nothing was removed from this browser. Check your connection, then check again.";

// The rule the backend's repository applies (ADR-0005).
const normalizeEmail = (email: string): string => email.trim().toLowerCase();

type Summary =
  | { status: "error" }
  | { status: "loaded"; data: AccountDeletionSummaryResponseDto }
  | { status: "loading" };

// `null`: this browser could not be checked.
type LocalCount = "loading" | null | number;

// `idle` the form, `pending` a deletion or a check out, `unknown` no answer
// either way (Check again), `deleted` the server said it is gone and the
// browser's data is being erased.
type Phase = "deleted" | "idle" | "pending" | "unknown";

type FieldErrors = { email?: string; password?: string };

const getRefusalMessage = (reason: AccountDeletionRefusal): string => {
  switch (reason) {
    case "wrong-password": {
      return AccountMessage.WRONG_PASSWORD;
    }
    case "email-mismatch": {
      return AccountMessage.EMAIL_MISMATCH;
    }
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "session-changed": {
      return "You're signed in as another user now. Reload the page.";
    }
    case "not-sent": {
      return "Couldn't reach the server. Nothing was deleted. Try again.";
    }
    case "not-deleted": {
      return "Your account wasn't deleted. Try again.";
    }
    case "invalid": {
      return GENERIC_ERROR_MESSAGE;
    }
    case "password-required": {
      return SET_PASSWORD_FIRST_MESSAGE;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

const getLocalCountLine = (count: LocalCount): string => {
  if (count === "loading") {
    return "Checking this browser for unsent changes…";
  }

  return count === null
    ? "Couldn't check this browser for unsent changes"
    : `Documents with unsent changes in this browser: ${String(count)}`;
};

type Properties = {
  // The account the page was drawn for: its email is the confirmation, and
  // its data is what this browser erases after the deletion.
  email: string;
  // False for an account made through Google that has no password yet: the
  // deletion needs one (ADR-0026, decision 5), so the section points to
  // "Set a password" instead of offering the dialog.
  hasPassword?: boolean;
  userId: string;
};

// The "Delete account" row of the red-framed Delete account card of /settings (ADR-0024,
// decisions 11 and 12). The dialog first names what goes: the server's summary (documents in
// any state and how many are shared, the people who lose access, spaces)
// and this browser's count of documents with unsent changes. The deletion
// needs the password and the account's email typed. Unlike Sign out, which
// erases before it goes, nothing in this browser is erased before the server
// answers: a refusal, or an unknown outcome where GET /auth/me finds the
// account, keeps everything. Only `deleted` erases (eraseDeletedAccountData),
// then the page leaves for /sign-in with a message. One request at a time;
// while one is out, or the browser is being erased, the dialog does not
// close. Answers that come back after the dialog closed change nothing.
const DeleteAccountSection: FC<Properties> = ({
  email,
  hasPassword = true,
  userId,
}) => {
  const router = useRouter();
  const headingId = useId();
  const passwordId = useId();
  const emailId = useId();
  const [isOpen, setIsOpen] = useState(false);
  // Also set when the server answers 409 `password-required` (the password
  // was removed in another tab).
  const [isPasswordMissing, setIsPasswordMissing] = useState(!hasPassword);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [summary, setSummary] = useState<Summary>({ status: "loading" });
  const [localCount, setLocalCount] = useState<LocalCount>("loading");
  const [phase, setPhase] = useState<Phase>("idle");
  const [password, setPassword] = useState("");
  const [typedEmail, setTypedEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  // Bumped on every opening and closing: an answer of an earlier one lands
  // nowhere.
  const epochRef = useRef(0);
  const isBusyRef = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const loadSummary = async (epoch: number): Promise<void> => {
    setSummary({ status: "loading" });

    const result = await accountDeletionSummaryAction().catch(() => null);

    if (epoch !== epochRef.current) {
      return;
    }

    setSummary(
      result?.status === "success"
        ? { status: "loaded", data: result.data }
        : { status: "error" },
    );
  };

  const loadLocalCount = async (epoch: number): Promise<void> => {
    setLocalCount("loading");

    const count = isLocalCopyStorageAvailable()
      ? await settleWithin(
          countLocalCopiesOfUser(userId),
          LOCAL_COPIES_COUNT_TIMEOUT,
        )
      : 0;

    if (epoch === epochRef.current) {
      setLocalCount(count);
    }
  };

  const onOpenChange = (next: boolean): void => {
    // A request out, or the erasing after the deletion, keeps it open.
    if (isBusyRef.current) {
      return;
    }

    epochRef.current += 1;
    setIsOpen(next);

    if (next) {
      setPhase("idle");
      setPassword("");
      setTypedEmail("");
      setFieldErrors({});
      setRefusal(null);
      setNotice("");
      void loadSummary(epochRef.current);
      void loadLocalCount(epochRef.current);
    }
  };

  const finish = async (): Promise<void> => {
    setPhase("deleted");
    setRefusal(null);
    setNotice("Account deleted. Removing its data from this browser…");

    const isErased = await eraseDeletedAccountData(userId);

    if (!isErased) {
      toast.error("Some of this account's data couldn't be removed", {
        description:
          "Clear this site's data in the browser's settings to remove it.",
        duration: 10_000,
      });
    }

    router.replace(SIGNED_OUT_PATH);
  };

  const applyStatus = async (status: AccountDeletionStatus): Promise<void> => {
    switch (status.status) {
      case "deleted": {
        await finish();

        return;
      }
      case "exists": {
        setPhase("idle");
        setRefusal(getRefusalMessage("not-deleted"));

        return;
      }
      case "unknown": {
        setPhase("unknown");
        setRefusal(UNKNOWN_MESSAGE);

        return;
      }
      default: {
        const exhaustive: never = status;

        return exhaustive;
      }
    }
  };

  // The server action itself got no answer: ask whether the account is
  // still there, never erase on a guess.
  const checkStatus = async (): Promise<AccountDeletionStatus> => {
    return await accountDeletionStatusAction().catch(
      () => ({ status: "unknown" }) as const,
    );
  };

  const applyResult = async (result: AccountDeletionResult): Promise<void> => {
    switch (result.status) {
      case "deleted": {
        await finish();

        return;
      }
      case "refused": {
        setPhase("idle");

        if (result.reason === "password-required") {
          setIsPasswordMissing(true);
          setIsOpen(false);

          return;
        }

        setRefusal(getRefusalMessage(result.reason));

        if (result.reason === "wrong-password") {
          passwordRef.current?.focus();
        }

        if (result.reason === "email-mismatch") {
          emailRef.current?.focus();
        }

        return;
      }
      case "unknown": {
        setPhase("unknown");
        setRefusal(UNKNOWN_MESSAGE);

        return;
      }
      default: {
        const exhaustive: never = result;

        return exhaustive;
      }
    }
  };

  const run = async (task: () => Promise<void>): Promise<void> => {
    if (isBusyRef.current) {
      return;
    }

    isBusyRef.current = true;
    setPhase("pending");
    setRefusal(null);

    try {
      await task();
    } finally {
      isBusyRef.current = false;
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (isBusyRef.current || summary.status !== "loaded" || phase !== "idle") {
      return;
    }

    const errors: FieldErrors = {};

    if (password.length === 0) {
      errors.password = UserValidationMessage.PASSWORD_REQUIRED;
    }

    // The backend would answer 422 `email-mismatch`; no request is needed.
    if (normalizeEmail(typedEmail) !== normalizeEmail(email)) {
      errors.email = AccountMessage.EMAIL_MISMATCH;
    }

    setFieldErrors(errors);

    if (errors.password !== undefined) {
      passwordRef.current?.focus();

      return;
    }

    if (errors.email !== undefined) {
      emailRef.current?.focus();

      return;
    }

    void run(async () => {
      const result = await accountDeleteAction(
        { email: typedEmail, password },
        userId,
      ).catch(() => null);

      await (result === null
        ? applyStatus(await checkStatus())
        : applyResult(result));
    });
  };

  const onCheckAgain = (): void => {
    void run(async () => {
      await applyStatus(await checkStatus());
    });
  };

  const isPending = phase === "pending" || phase === "deleted";
  const canDelete = summary.status === "loaded" && phase === "idle";

  const missingPassword = (
    <p role="status" className="text-sm">
      {SET_PASSWORD_FIRST_MESSAGE}.{" "}
      <a
        href={`#${PASSWORD_SECTION_ID}`}
        className="underline underline-offset-4"
      >
        Go to Password
      </a>
    </p>
  );

  return (
    <SettingsRow
      as="section"
      labelledBy={headingId}
      label={<h3 id={headingId}>Delete account</h3>}
      hint="Deletes your account with your documents, spaces and files, including documents you share: the people you share them with lose them too. It can't be undone."
      control={
        !isPasswordMissing && (
          <AlertDialog open={isOpen} onOpenChange={onOpenChange}>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="destructive" size="sm">
                Delete account…
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent
              onEscapeKeyDown={(event) => {
                if (isBusyRef.current) {
                  event.preventDefault();
                }
              }}
            >
              <form noValidate aria-busy={isPending} onSubmit={onSubmit}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Everything below is deleted for good, for you and for
                    everyone you share with.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="mt-4 flex flex-col gap-4 text-sm">
                  {summary.status === "loading" && (
                    <p role="status">Checking what will be deleted…</p>
                  )}
                  {summary.status === "error" && (
                    <div className="flex items-center gap-3">
                      <p>Couldn&apos;t load what will be deleted.</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          void loadSummary(epochRef.current);
                        }}
                      >
                        Try again
                      </Button>
                    </div>
                  )}
                  {summary.status === "loaded" && (
                    <ul className="flex list-disc flex-col gap-1 pl-5">
                      <li>
                        {`Documents: ${String(summary.data.documents)}, ${String(summary.data.sharedDocuments)} of them shared`}
                      </li>
                      <li>
                        {`People who lose access: ${String(summary.data.people)}`}
                      </li>
                      <li>{`Spaces: ${String(summary.data.spaces)}`}</li>
                      <li>{getLocalCountLine(localCount)}</li>
                    </ul>
                  )}
                  <p>
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-sm underline underline-offset-4"
                      onClick={() => {
                        setIsExportOpen(true);
                      }}
                    >
                      Download your documents first
                    </Button>
                  </p>
                  <FieldGroup className="gap-4">
                    <Field data-invalid={fieldErrors.password !== undefined}>
                      <FieldLabel htmlFor={passwordId}>Password</FieldLabel>
                      <PasswordInput
                        ref={passwordRef}
                        id={passwordId}
                        autoComplete="current-password"
                        value={password}
                        readOnly={isPending}
                        aria-invalid={fieldErrors.password !== undefined}
                        onChange={(event) => {
                          setPassword(event.target.value);
                        }}
                      />
                      {fieldErrors.password !== undefined && (
                        <FieldError>{fieldErrors.password}</FieldError>
                      )}
                    </Field>
                    <Field data-invalid={fieldErrors.email !== undefined}>
                      <FieldLabel htmlFor={emailId}>Your email</FieldLabel>
                      <Input
                        ref={emailRef}
                        id={emailId}
                        type="email"
                        autoComplete="off"
                        value={typedEmail}
                        readOnly={isPending}
                        aria-invalid={fieldErrors.email !== undefined}
                        onChange={(event) => {
                          setTypedEmail(event.target.value);
                        }}
                      />
                      <FieldDescription>
                        Type {email} to confirm.
                      </FieldDescription>
                      {fieldErrors.email !== undefined && (
                        <FieldError>{fieldErrors.email}</FieldError>
                      )}
                    </Field>
                  </FieldGroup>
                  <p role="alert" className="text-destructive empty:hidden">
                    {refusal}
                  </p>
                  <p role="status" className="empty:hidden">
                    {notice}
                  </p>
                </div>
                <AlertDialogFooter className="mt-6">
                  <AlertDialogCancel
                    type="button"
                    aria-disabled={isPending}
                    onClick={(event) => {
                      if (isBusyRef.current) {
                        event.preventDefault();
                      }
                    }}
                  >
                    Cancel
                  </AlertDialogCancel>
                  {phase === "unknown" ? (
                    <Button type="button" onClick={onCheckAgain}>
                      Check again
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      variant="destructive"
                      aria-disabled={!canDelete}
                      aria-busy={isPending}
                    >
                      {isPending ? (
                        <>
                          <Spinner />
                          Deleting…
                        </>
                      ) : (
                        "Delete account"
                      )}
                    </Button>
                  )}
                </AlertDialogFooter>
              </form>
              <ExportDocumentsDialog
                isOpen={isExportOpen}
                onOpenChange={setIsExportOpen}
                description="All the documents you own, in any state, as one .zip. Deleting the account doesn't wait for it."
                request={{ scope: "account" }}
              />
            </AlertDialogContent>
          </AlertDialog>
        )
      }
    >
      {isPasswordMissing && missingPassword}
    </SettingsRow>
  );
};

export { DeleteAccountSection };
