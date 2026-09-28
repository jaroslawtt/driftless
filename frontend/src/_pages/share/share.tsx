import Link from "next/link";
import { redirect } from "next/navigation";
import { type FC } from "react";
import { Button } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { getDocumentPath } from "~/libs/helpers/helpers";
import { joinShareLink } from "~/packages/documents/api/api";

type Properties = {
  params: Promise<{ token: string }>;
};

// `/share/<token>` (ADR-0008, decisions 2 and 3). The proxy lets only a
// visitor with a session cookie in, so this server component opens the link
// on the backend — the join, which makes the user a member — and goes on to
// the document. The join runs here, on the server, and nowhere in the
// browser. A link that no longer works (unknown token, turned off) gets its
// own page; a session the backend rejects goes to sign-in and back to this
// same link; any other failure goes to `app/error.tsx`.
const SharePage: FC<Properties> = async ({ params }) => {
  const { token } = await params;
  const joined = await joinShareLink(
    token,
    AppRoute.SHARE.replace(":token", encodeURIComponent(token)),
  );

  if (joined !== null) {
    redirect(getDocumentPath(joined.documentId));
  }

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          This link no longer works
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          The owner may have turned it off or replaced it with a new one. Ask
          them to share the document again.
        </p>
      </div>
      <div>
        <Button asChild>
          <Link href={AppRoute.ROOT}>Go to your documents</Link>
        </Button>
      </div>
    </main>
  );
};

export { SharePage };
