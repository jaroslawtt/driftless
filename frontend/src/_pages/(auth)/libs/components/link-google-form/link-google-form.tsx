"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FC, useState, useTransition } from "react";
import { PasswordInput } from "~/libs/components/components";
import {
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  Spinner,
} from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";
import {
  FORGOT_PASSWORD_SOURCE_PARAMETER,
  GOOGLE_LINK_SOURCE,
  googleLinkAction,
  googleLinkCancelAction,
} from "~/packages/google-sign-in/google-sign-in";

type Properties = {
  next: null | string;
};

const FORGOT_PASSWORD_PATH = `${AppRoute.FORGOT_PASSWORD}?${FORGOT_PASSWORD_SOURCE_PARAMETER}=${GOOGLE_LINK_SOURCE}`;

// The link screen's form (ADR-0026, decision 11): the password of the account
// that already has the Google address. One request at a time; a wrong password
// stays here with the text kept, a spent link goes to a `/sign-in` status.
const LinkGoogleForm: FC<Properties> = ({ next }) => {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<null | string>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // The action resolves before the navigation that follows finishes; the
  // transition keeps the button busy for that moment.
  const [isNavigating, startNavigation] = useTransition();
  const isBusy = isSubmitting || isNavigating;

  const handleSubmit = async (): Promise<void> => {
    if (isBusy) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const result = await googleLinkAction(password, next);

      switch (result.status) {
        case "success": {
          startNavigation(() => {
            router.replace(getPathWithNext(AppRoute.AUTH_COMPLETE, next));
          });

          break;
        }

        case "redirect": {
          startNavigation(() => {
            router.replace(result.path);
          });

          break;
        }

        case "error": {
          setError(result.message);

          break;
        }

        default: {
          const exhaustive: never = result;

          return exhaustive;
        }
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = async (): Promise<void> => {
    if (isBusy) {
      return;
    }

    setIsSubmitting(true);

    try {
      await googleLinkCancelAction();
    } catch {
      // The cookie expires by itself; leaving is what the person asked for.
    }

    startNavigation(() => {
      router.replace(getPathWithNext(AppRoute.SIGN_IN, getSafeNextPath(next)));
    });
    setIsSubmitting(false);
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <FieldGroup className="gap-4">
        <Field>
          <div className="flex items-baseline justify-between gap-2">
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Link
              href={FORGOT_PASSWORD_PATH}
              className="underline-wipe text-xs text-muted-foreground hover:text-foreground"
            >
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
            autoComplete="current-password"
            autoFocus
            aria-invalid={error !== null}
            className="h-9.5"
          />
        </Field>
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {error}
        </p>
        <Button
          type="submit"
          size="lg"
          aria-disabled={isBusy}
          aria-busy={isBusy}
          className="h-9.5 w-full"
        >
          {isBusy ? (
            <>
              <Spinner />
              Connecting…
            </>
          ) : (
            "Connect Google"
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          aria-disabled={isBusy}
          onClick={() => void handleCancel()}
          className="h-9.5 w-full"
        >
          Cancel
        </Button>
      </FieldGroup>
    </form>
  );
};

export { LinkGoogleForm };
