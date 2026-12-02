"use client";
import { AccountMessage } from "@shared/index";
import { type FC, useEffect, useId, useRef, useState } from "react";
import { PASSWORD_SECTION_ID } from "../../constants/constants";
import { SettingsRow } from "../settings-row/settings-row";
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

// The Password row of an account with no password (ADR-0026, decision 5):
// "Set a password" opens the row, where one button mails a link to the account's address; the link opens the
// reset page, which sets the first password and ends every session. One
// request at a time; the result comes only from the server's answer, a
// success in a polite status line, a refusal (429 included) in an alert.
const PasswordSetupSection: FC<Properties> = ({ onAlreadySet }) => {
  const headingId = useId();
  const panelId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const sendRef = useRef<HTMLButtonElement>(null);
  const isPendingRef = useRef(false);

  // "Go to Password" in the Email, Google and Delete account rows, and any
  // arrival at #password-section (a page opened there, a hash changed to it),
  // open the row and put focus on "Email me a link". A click on such a link
  // counts too: when the hash is already #password-section it changes
  // nothing and no hashchange comes.
  useEffect(() => {
    const anchor = `#${PASSWORD_SECTION_ID}`;
    const reveal = (): void => {
      setIsOpen(true);
      setFocusRequest((count) => count + 1);
    };
    const onHashChange = (): void => {
      if (window.location.hash === anchor) {
        reveal();
      }
    };
    const onClick = (event: MouseEvent): void => {
      if (
        event.target instanceof Element &&
        event.target.closest(`a[href="${anchor}"]`) !== null
      ) {
        reveal();
      }
    };
    // After the first paint, so the server's HTML and the first client
    // render stay the same.
    const frame = requestAnimationFrame(onHashChange);

    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("click", onClick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", onHashChange);
      document.removeEventListener("click", onClick);
    };
  }, []);

  useEffect(() => {
    if (focusRequest > 0) {
      sendRef.current?.focus();
    }
  }, [focusRequest]);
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
    <SettingsRow
      as="section"
      id={PASSWORD_SECTION_ID}
      labelledBy={headingId}
      label={
        <h3
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="outline-none"
        >
          Password
        </h3>
      }
      hint="Your account signs in with Google and has no password."
      control={
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={isOpen}
          aria-controls={isOpen ? panelId : undefined}
          aria-disabled={isPending}
          onClick={() => {
            if (isPendingRef.current) {
              return;
            }

            setRefusal(null);
            setNotice("");
            setIsOpen(!isOpen);
          }}
        >
          {isOpen ? "Cancel" : "Set a password"}
        </Button>
      }
    >
      {isOpen && (
        <div id={panelId} className="flex flex-col gap-4">
          <p className="text-[13px] text-foreground-600">
            We email a link to set one; opening it signs you out everywhere.
          </p>
          <p role="alert" className="text-sm text-destructive empty:hidden">
            {refusal}
          </p>
          <p role="status" className="text-sm empty:hidden">
            {notice}
          </p>
          <Button
            ref={sendRef}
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
      )}
    </SettingsRow>
  );
};

export { PasswordSetupSection };
