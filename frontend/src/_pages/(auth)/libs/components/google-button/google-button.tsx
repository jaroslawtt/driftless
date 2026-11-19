import { type FC } from "react";
import { buttonVariants } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";
import { getPathWithNext } from "~/libs/helpers/helpers";
import { GOOGLE_START_PATH } from "~/packages/google-sign-in/google-sign-in";

type Properties = {
  // Where to go once signed in; null goes to the root.
  next: null | string;
};

// "Continue with Google" (ADR-0026, decision 11): a link, not a form. The
// handler answers with a redirect to Google, so a plain anchor is right (a
// Next `Link` would prefetch a route handler). `next` rides in the query and
// is checked again by the handler.
const GoogleButton: FC<Properties> = ({ next }) => {
  return (
    <>
      <a
        href={getPathWithNext(GOOGLE_START_PATH, next)}
        className={cn(
          buttonVariants({ variant: "outline", size: "lg" }),
          "h-9.5 w-full",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4"
          focusable="false"
        >
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
          />
        </svg>
        Continue with Google
      </a>
      <div
        role="separator"
        className="my-5 flex items-center gap-3 text-xs text-muted-foreground"
      >
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
};

export { GoogleButton };
