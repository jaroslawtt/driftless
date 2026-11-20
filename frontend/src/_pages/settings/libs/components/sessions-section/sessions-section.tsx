"use client";
import { AccountMessage, type AccountSessionDto } from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { getSessionDevice } from "../../helpers/helpers";
import { type SessionsList } from "../../types/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
} from "~/libs/components/ui/ui";
import { getRelativeTimeLabel } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  type AccountFailure,
  accountSessionRevokeAction,
  accountSessionsRevokeOthersAction,
} from "~/packages/users/users";

const UNKNOWN_DEVICE = "Unknown device";

type Properties = {
  list: SessionsList;
  // Reads the sessions again; resolves once the answer is on screen.
  onReload: () => Promise<void>;
};

const getRefusalMessage = (reason: AccountFailure): string => {
  switch (reason) {
    case "not-found": {
      return "That session had already ended.";
    }
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "unreachable": {
      return "Couldn't reach the server. Check your connection and try again.";
    }
    case "already-linked":
    case "identity-taken":
    case "link-expired":
    case "not-linked":
    case "password-already-set":
    case "password-required":
    case "current-session":
    case "email-taken":
    case "error":
    case "invalid":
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

const getRevokedOthersMessage = (revoked: number): string => {
  if (revoked === 0) {
    return "No other sessions were signed in.";
  }

  return revoked === 1
    ? "Signed out of 1 other session."
    : `Signed out of ${String(revoked)} other sessions.`;
};

const getDeviceName = (session: AccountSessionDto): string => {
  return getSessionDevice(session.userAgent) ?? UNKNOWN_DEVICE;
};

// The Sessions section of /settings (ADR-0024, decisions 6 and 8): every
// unexpired session of the user, this device first, with the device its
// browser named, when it began and when it was last used. "Sign out" ends one
// other session, "Sign out of all other sessions" (behind a confirmation)
// ends the rest; this one ends with the ordinary Sign out. One request at a
// time: while one is out every button is aria-disabled and ignored. The list
// on screen is only the server's answer, read again after each change; the
// result is spoken in a polite status line, a refusal in an alert.
const SessionsSection: FC<Properties> = ({ list, onReload }) => {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");

  // The button that was pressed is gone with its row: focus goes to the
  // heading rather than to the page's body.
  const keepFocus = (): void => {
    if (
      document.activeElement === null ||
      document.activeElement === document.body
    ) {
      headingRef.current?.focus();
    }
  };

  const run = async (
    request: () => Promise<{ message: string } | { refusal: string }>,
  ): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    isPendingRef.current = true;
    setIsPending(true);
    setRefusal(null);
    setNotice("");

    try {
      const outcome = await request();

      await onReload();

      if ("refusal" in outcome) {
        setRefusal(outcome.refusal);
      } else {
        setNotice(outcome.message);
      }
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);
      keepFocus();
    }
  };

  const revokeOne = (session: AccountSessionDto): void => {
    void run(async () => {
      const result = await accountSessionRevokeAction(session.id);

      return result.status === "success"
        ? { message: `Signed out of ${getDeviceName(session)}.` }
        : { refusal: getRefusalMessage(result.reason) };
    });
  };

  const revokeOthers = (): void => {
    setIsConfirming(false);
    void run(async () => {
      const result = await accountSessionsRevokeOthersAction();

      return result.status === "success"
        ? { message: getRevokedOthersMessage(result.data.revoked) }
        : { refusal: getRefusalMessage(result.reason) };
    });
  };

  const now = list.status === "loaded" ? new Date(list.readAt) : null;
  const others =
    list.status === "loaded"
      ? list.items.filter((session) => !session.isCurrent)
      : [];

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="text-[15px] font-semibold outline-none"
        >
          Sessions
        </h2>
        <p className="text-[13px] text-foreground-600">
          Devices signed in to your account. The device name is what its browser
          reported. A device you sign out keeps any changes it had not sent
          until it goes online again.
        </p>
      </div>

      {list.status === "error" ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm">
            Couldn&apos;t load your sessions.
          </p>
          <Button
            variant="outline"
            aria-disabled={isPending}
            onClick={() => {
              void run(() => Promise.resolve({ message: "" }));
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <ul
          aria-busy={isPending}
          className="flex flex-col divide-y divide-border rounded-lg border border-border"
        >
          {list.items.map((session) => {
            const device = getDeviceName(session);
            const lastUsed =
              now === null ? "" : getRelativeTimeLabel(session.lastUsedAt, now);
            const started =
              now === null ? "" : getRelativeTimeLabel(session.createdAt, now);

            return (
              <li
                key={session.id}
                className="flex items-center gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2 text-[13.5px] font-medium">
                    <span className="truncate">{device}</span>
                    {session.isCurrent && (
                      <Badge variant="secondary">This device</Badge>
                    )}
                  </span>
                  <span className="text-[12.5px] text-foreground-600">
                    {session.isCurrent
                      ? `Signed in ${started} · Active now`
                      : `Signed in ${started} · Last used ${lastUsed}`}
                  </span>
                </div>
                {!session.isCurrent && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-disabled={isPending}
                    aria-label={`Sign out of ${device}, last used ${lastUsed}`}
                    onClick={() => {
                      revokeOne(session);
                    }}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {others.length > 0 && (
        <AlertDialog
          open={isConfirming}
          onOpenChange={(isOpen) => {
            // A request still out keeps the dialog shut.
            setIsConfirming(isOpen && !isPendingRef.current);
          }}
        >
          <AlertDialogTrigger asChild>
            <Button
              variant="outline"
              className="w-fit"
              aria-disabled={isPending}
            >
              Sign out of all other sessions
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Sign out of all other sessions?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Every other device signed in to your account will be signed out.
                This device stays signed in.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={revokeOthers}>
                Sign out of other sessions
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      <p role="alert" className="text-sm text-destructive empty:hidden">
        {refusal}
      </p>
      <p role="status" className="text-sm empty:hidden">
        {notice}
      </p>
    </section>
  );
};

export { SessionsSection };
