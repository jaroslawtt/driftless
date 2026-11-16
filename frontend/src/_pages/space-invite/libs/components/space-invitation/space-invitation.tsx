"use client";
import { type FC, useActionState } from "react";
import { SpaceLinkUnavailable } from "../space-link-unavailable/space-link-unavailable";
import { Button, Spinner } from "~/libs/components/ui/ui";
import { type SpaceLinkJoinActionState } from "~/packages/spaces/spaces";

type Properties = {
  // spaceLinkJoinAction with the token bound on the server.
  join: (state: SpaceLinkJoinActionState) => Promise<SpaceLinkJoinActionState>;
};

const INITIAL_STATE: SpaceLinkJoinActionState = { status: "idle" };

// Shown instead of joining when /space-invite/<token> was opened from
// another site (see the page). Joining takes a press of "Open space", a POST
// server action that Next accepts only from this origin. The space's name is
// not shown: the user may see it only once they have joined.
const SpaceInvitation: FC<Properties> = ({ join }) => {
  const [state, formAction, isPending] = useActionState(join, INITIAL_STATE);

  if (state.status === "unavailable") {
    return <SpaceLinkUnavailable />;
  }

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          You&apos;ve been invited to a space
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Open it to add it and its documents to your sidebar.
        </p>
      </div>
      <form action={formAction}>
        <Button type="submit" disabled={isPending} aria-busy={isPending}>
          {isPending ? (
            <>
              <Spinner />
              Opening…
            </>
          ) : (
            "Open space"
          )}
        </Button>
      </form>
    </main>
  );
};

export { SpaceInvitation };
