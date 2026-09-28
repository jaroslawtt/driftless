"use client";
import { type FC, useActionState } from "react";
import { ShareLinkUnavailable } from "../share-link-unavailable/share-link-unavailable";
import { Button, Spinner } from "~/libs/components/ui/ui";
import { type ShareLinkJoinActionState } from "~/packages/documents/documents";

type Properties = {
  // shareLinkJoinAction with the token bound on the server.
  join: (state: ShareLinkJoinActionState) => Promise<ShareLinkJoinActionState>;
};

const INITIAL_STATE: ShareLinkJoinActionState = { status: "idle" };

// Shown instead of joining when /share/<token> was opened from another site
// (see the page). Joining takes a press of "Open document", a POST server
// action that Next accepts only from this origin. There is no document title
// here: the user may see the document only once they have joined.
const ShareLinkInvitation: FC<Properties> = ({ join }) => {
  const [state, formAction, isPending] = useActionState(join, INITIAL_STATE);

  if (state.status === "unavailable") {
    return <ShareLinkUnavailable />;
  }

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          You&apos;ve been invited to a document
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Open it to add it to your shared documents.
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
            "Open document"
          )}
        </Button>
      </form>
    </main>
  );
};

export { ShareLinkInvitation };
