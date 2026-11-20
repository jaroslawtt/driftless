"use client";
import { AccountMessage } from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { PASSWORD_SECTION_ID } from "../../constants/constants";
import { Button, Spinner } from "~/libs/components/ui/ui";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  type AccountFailure,
  accountPasswordSetupAction,
} from "~/packages/users/users";

const getRefusalMessage = (reason: AccountFailure): string => {
  switch (reason) {
    case "password-already-set": {
      return AccountMessage.PASSWORD_ALREADY_SET;
    }
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "unreachable": {
      return "Couldn't reach the server, so the email may not have been sent. Check your connection and try again.";
    }
    case "already-linked":
    case "current-session":
    case "email-taken":
    case "error":
    case "identity-taken":
    case "invalid":
    case "link-expired":
    case "not-found":
    case "not-linked":
    case "password-required":
    case "same-email":
    case "wrong-password": {
      return GENERIC_ERROR_MESSAGE;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

type Properties = {
  // Called when the server says the account has a password after all (set in
  // another tab): the page then shows the ordinary change form.
  onAlreadySet: () => void;
};

// The Password section of an account with no password (ADR-0026, decision
// 5): one button mails a link to the account's address; the link opens the
// reset page, which sets the first password and ends every session. One
// request at a time; the result comes only from the server's answer, a
// success in a polite status line, a refusal (429 included) in an alert.
const PasswordSetupSection: FC<Properties> = ({ onAlreadySet }) => {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");

  const send = async (): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    isPendingRef.current = true;
    setIsPending(true);
    setRefusal(null);
    setNotice("");

    try {
      const result = await accountPasswordSetupAction();

      if (result.status === "success") {
        setNotice(result.data.message);
        headingRef.current?.focus();

        return;
      }

      if (result.reason === "password-already-set") {
        onAlreadySet();

        return;
      }

      setRefusal(getRefusalMessage(result.reason));
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);
    }
  };

  return (
    <section
      id={PASSWORD_SECTION_ID}
      aria-labelledby={headingId}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="text-[15px] font-semibold"
        >
          Set a password
        </h2>
        <p className="text-[13px] text-foreground-600">
          Your account signs in with Google and has no password. We email a link
          to set one; opening it signs you out everywhere.
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {refusal}
        </p>
        <p role="status" className="text-sm empty:hidden">
          {notice}
        </p>
        <Button
          type="button"
          aria-disabled={isPending}
          aria-busy={isPending}
          className="w-fit"
          onClick={() => {
            void send();
          }}
        >
          {isPending ? (
            <>
              <Spinner />
              Sending…
            </>
          ) : (
            "Email me a link"
          )}
        </Button>
      </div>
    </section>
  );
};

export { PasswordSetupSection };
