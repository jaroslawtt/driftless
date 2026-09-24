"use client";
import { type FC } from "react";
import { SignOutButton } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { userSignOutAction } from "~/packages/users/users";

type Properties = {
  error: Error & { digest?: string };
  // Re-fetches the failed segment from the server and renders it again.
  unstable_retry: () => void;
};

// Bound to `app/error.tsx`. A signed-in user whose page failed (backend down,
// a 5xx) cannot get to /sign-in on their own: the proxy sends anyone with a
// session cookie back to `/`. So besides a retry the page offers sign-out,
// which deletes the cookie even when the backend is unreachable.
//
// The retry uses `unstable_retry`, not `reset`: Next's docs say `reset` only
// re-renders without re-fetching, and the error here comes from a server
// component, so `reset` would render the same failure again.
const AppErrorPage: FC<Properties> = ({ unstable_retry }) => {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          We could not load this page. Try again in a moment, or sign out.
        </p>
      </div>
      <div className="flex gap-3">
        <Button type="button" onClick={unstable_retry}>
          Try again
        </Button>
        <form action={userSignOutAction}>
          <SignOutButton />
        </form>
      </div>
    </main>
  );
};

export { AppErrorPage };
