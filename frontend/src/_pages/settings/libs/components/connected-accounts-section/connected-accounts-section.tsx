"use client";
import { AccountMessage, type AccountGoogleResponseDto } from "@shared/index";
import { type FC, type FormEvent, useId, useRef, useState } from "react";
import { PASSWORD_SECTION_ID } from "../../constants/constants";
import { SettingsRow } from "../settings-row/settings-row";
import { PasswordInput } from "~/libs/components/components";
import {
  Button,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Spinner,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  GOOGLE_INTENT_PARAMETER,
  GOOGLE_START_PATH,
  GoogleFlowIntent,
  GoogleSettingsStatus,
  googleLinkCancelAction,
} from "~/packages/google-sign-in/google-sign-in";
import {
  type AccountFailure,
  accountGoogleDisconnectAction,
  accountGoogleLinkAction,
} from "~/packages/users/users";

type GoogleIdentity = NonNullable<AccountGoogleResponseDto["identity"]>;

// Where "Connect Google" starts the flow: a plain link (the handler answers
// with a redirect to Google), returning to this page.
const CONNECT_PATH = `${GOOGLE_START_PATH}?${GOOGLE_INTENT_PARAMETER}=${GoogleFlowIntent.LINK}&next=${encodeURIComponent(AppRoute.SETTINGS)}`;

const EXPIRED_MESSAGE =
  "The Google sign-in expired before it was confirmed. Connect Google again.";

// The `?google=` values the flow returns with (ADR-0026, decision 11), as the
// polite status line says them. `confirm` has no line: the password form is
// the answer.
const RETURN_MESSAGES: Record<string, string> = {
  [GoogleSettingsStatus.FAILED]: "Couldn't connect Google. Try again.",
  [GoogleSettingsStatus.CANCELLED]: "Google sign-in was canceled.",
  [GoogleSettingsStatus.UNAVAILABLE]:
    "Google isn't available right now. Try again later.",
  [GoogleSettingsStatus.EMAIL_UNVERIFIED]:
    "Google hasn't verified that email address, so it can't be connected.",
  [GoogleSettingsStatus.ALREADY_LINKED]:
    "A Google account is already connected to this account.",
  [GoogleSettingsStatus.IDENTITY_TAKEN]:
    "That Google account is connected to another account.",
};

const getRefusalMessage = (reason: AccountFailure): string => {
  switch (reason) {
    case "wrong-password": {
      return AccountMessage.WRONG_PASSWORD;
    }
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "already-linked": {
      return RETURN_MESSAGES[GoogleSettingsStatus.ALREADY_LINKED] ?? "";
    }
    case "identity-taken": {
      return RETURN_MESSAGES[GoogleSettingsStatus.IDENTITY_TAKEN] ?? "";
    }
    case "link-expired": {
      return EXPIRED_MESSAGE;
    }
    case "not-linked": {
      return "Google wasn't connected to this account.";
    }
    case "unreachable": {
      return "Couldn't reach the server, so nothing may have changed. Check your connection and try again.";
    }
    case "current-session":
    case "email-taken":
    case "error":
    case "invalid":
    case "not-found":
    case "password-already-set":
    case "password-required":
    case "same-email": {
      return GENERIC_ERROR_MESSAGE;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

type PasswordFormProperties = {
  error: null | string;
  inputId: string;
  isCancelShown: boolean;
  isDestructive: boolean;
  isPending: boolean;
  label: string;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  pendingLabel: string;
  value: string;
};

const PasswordForm: FC<PasswordFormProperties> = ({
  error,
  inputId,
  isCancelShown,
  isDestructive,
  isPending,
  label,
  onCancel,
  onChange,
  onSubmit,
  pendingLabel,
  value,
}) => (
  <form
    noValidate
    aria-busy={isPending}
    onSubmit={onSubmit}
    className="max-w-[360px]"
  >
    <FieldGroup className="gap-4">
      <Field data-invalid={error !== null}>
        <FieldLabel htmlFor={inputId}>Current password</FieldLabel>
        <PasswordInput
          id={inputId}
          autoComplete="current-password"
          value={value}
          readOnly={isPending}
          aria-invalid={error !== null}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
        {error !== null && <FieldError>{error}</FieldError>}
      </Field>
      <div className="flex gap-2">
        <Button
          type="submit"
          variant={isDestructive ? "destructive" : "default"}
          aria-disabled={isPending}
          aria-busy={isPending}
          className="w-fit"
        >
          {isPending ? (
            <>
              <Spinner />
              {pendingLabel}
            </>
          ) : (
            label
          )}
        </Button>
        {isCancelShown && (
          <Button
            type="button"
            variant="outline"
            aria-disabled={isPending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        )}
      </div>
    </FieldGroup>
  </form>
);

const SetPasswordFirst: FC<{ action: string }> = ({ action }) => (
  <p role="status" className="text-sm">
    Set a password first to {action}.{" "}
    <a
      href={`#${PASSWORD_SECTION_ID}`}
      className="underline underline-offset-4"
    >
      Go to Password
    </a>
  </p>
);

type Properties = {
  // Whether the account has a password as the server read it for this page.
  hasPassword: boolean;
  // The Google identity as the server read it, null when none.
  identity: GoogleIdentity | null;
  // Called after the server changed the link: the page redraws, and after a
  // disconnect (every other session ended) the sessions are read again.
  onChanged: (change: "connected" | "disconnected") => void;
  // The address of a pending link (the `google-link` cookie, read on the
  // server), null when there is none.
  pendingEmail: null | string;
  // The page's `?google=` value, null when absent.
  returnStatus: null | string;
};

// The Google row of the Sign-in card of /settings (ADR-0026, decisions 5-9
// and 11). Connect Google is the flow of tickets 05 and this one, then the
// account's password: the pending link waits in an httpOnly cookie the
// server action reads. "Disconnect" opens the row, which asks the password and ends the other
// sessions. An account with no password does neither and is pointed to "Set
// a password". One request at a time; the identity shown comes only from
// the server's answers, successes in a polite status line, refusals in an
// alert with the typed password kept.
const ConnectedAccountsSection: FC<Properties> = ({
  hasPassword: initialHasPassword,
  identity: initialIdentity,
  onChanged,
  pendingEmail,
  returnStatus,
}) => {
  const headingId = useId();
  const passwordId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [identity, setIdentity] = useState(initialIdentity);
  const [hasPassword, setHasPassword] = useState(initialHasPassword);
  // The password step of a link that came back from Google; gone once used,
  // canceled or refused for good.
  const [isConfirming, setIsConfirming] = useState(
    returnStatus === GoogleSettingsStatus.CONFIRM &&
      pendingEmail !== null &&
      initialIdentity === null,
  );
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<null | string>(null);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState(
    returnStatus === GoogleSettingsStatus.CONFIRM && pendingEmail === null
      ? EXPIRED_MESSAGE
      : returnStatus === null
        ? ""
        : (RETURN_MESSAGES[returnStatus] ?? ""),
  );

  const run = async (task: () => Promise<void>): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    if (password.length === 0) {
      setPasswordError("Password is required");
      document.getElementById(passwordId)?.focus();

      return;
    }

    isPendingRef.current = true;
    setIsPending(true);
    setRefusal(null);
    setNotice("");
    setPasswordError(null);

    try {
      await task();
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);
    }
  };

  const onLink = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void run(async () => {
      const result = await accountGoogleLinkAction(password);

      if (result.status === "success") {
        setIdentity(result.data.identity);
        setIsConfirming(false);
        setPassword("");
        setNotice(`Google (${result.data.identity.email}) connected.`);
        headingRef.current?.focus();
        onChanged("connected");

        return;
      }

      if (result.reason === "password-required") {
        setHasPassword(false);
        setIsConfirming(false);

        return;
      }

      setRefusal(getRefusalMessage(result.reason));

      if (result.reason === "wrong-password") {
        document.getElementById(passwordId)?.focus();
      }

      // The link was spent: the password step has nothing left to confirm.
      if (
        result.reason === "already-linked" ||
        result.reason === "identity-taken" ||
        result.reason === "link-expired"
      ) {
        setIsConfirming(false);
        setPassword("");
      }

      if (result.reason === "already-linked") {
        onChanged("connected");
      }
    });
  };

  const onDisconnect = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void run(async () => {
      const result = await accountGoogleDisconnectAction(password);

      if (result.status === "success") {
        setIdentity(null);
        setIsDisconnecting(false);
        setPassword("");
        setNotice("Google disconnected. Your other sessions were signed out.");
        headingRef.current?.focus();
        onChanged("disconnected");

        return;
      }

      if (result.reason === "password-required") {
        setHasPassword(false);

        return;
      }

      if (result.reason === "not-linked") {
        setIdentity(null);
        setIsDisconnecting(false);
        setPassword("");
      }

      setRefusal(getRefusalMessage(result.reason));

      if (result.reason === "wrong-password") {
        document.getElementById(passwordId)?.focus();
      }
    });
  };

  const onCancel = (): void => {
    if (isPendingRef.current) {
      return;
    }

    setIsConfirming(false);
    setPassword("");
    setPasswordError(null);
    setRefusal(null);
    setNotice("");
    void googleLinkCancelAction().catch(() => undefined);
  };

  // "Disconnect" opens the password form in the row; pressed again (as
  // "Cancel") it closes it and drops the typed password.
  const toggleDisconnect = (): void => {
    if (isPendingRef.current) {
      return;
    }

    if (!isDisconnecting) {
      requestAnimationFrame(() => document.getElementById(passwordId)?.focus());
    }

    setIsDisconnecting(!isDisconnecting);
    setPassword("");
    setPasswordError(null);
    setRefusal(null);
  };

  return (
    <SettingsRow
      as="section"
      labelledBy={headingId}
      label={
        <h3
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="outline-none"
        >
          Google
        </h3>
      }
      hint={
        <>
          {identity === null ? (
            "Not connected"
          ) : (
            <span className="text-foreground">{identity.email}</span>
          )}
          .{" "}
          {isConfirming && pendingEmail !== null
            ? `Enter your password to connect ${pendingEmail}.`
            : "Connecting asks for your password; disconnecting signs you out everywhere else."}
        </>
      }
      control={
        hasPassword &&
        (identity === null ? (
          !isConfirming && (
            <Button asChild size="sm">
              <a href={CONNECT_PATH}>Connect Google</a>
            </Button>
          )
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={isDisconnecting}
            aria-disabled={isPending}
            onClick={toggleDisconnect}
          >
            {isDisconnecting ? "Cancel" : "Disconnect"}
          </Button>
        ))
      }
    >
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {refusal}
      </p>
      <p role="status" className="text-sm empty:hidden">
        {notice}
      </p>
      {identity !== null && hasPassword && isDisconnecting && (
        <PasswordForm
          error={passwordError}
          inputId={passwordId}
          isCancelShown={false}
          isDestructive
          isPending={isPending}
          label="Disconnect Google"
          pendingLabel="Disconnecting…"
          value={password}
          onCancel={toggleDisconnect}
          onChange={setPassword}
          onSubmit={onDisconnect}
        />
      )}
      {identity !== null && !hasPassword && (
        <SetPasswordFirst action="disconnect Google" />
      )}
      {identity === null && !hasPassword && (
        <SetPasswordFirst action="connect Google" />
      )}
      {identity === null && hasPassword && isConfirming && (
        <PasswordForm
          error={passwordError}
          inputId={passwordId}
          isCancelShown
          isDestructive={false}
          isPending={isPending}
          label="Connect Google"
          pendingLabel="Connecting…"
          value={password}
          onCancel={onCancel}
          onChange={setPassword}
          onSubmit={onLink}
        />
      )}
    </SettingsRow>
  );
};

export { ConnectedAccountsSection };
