import Link from "next/link";
import { type FC } from "react";
import { Button } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";

// A space link that no longer works: unknown token, or the owner turned the
// link off or replaced it. Drawn by the page and by the invitation after
// "Open space". The page answers 200, not 404, as /share/<token> does: it
// only informs, and a 256-bit token gives a guesser nothing to learn from
// a status code.
const SpaceLinkUnavailable: FC = () => {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          This link no longer works
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          The owner may have turned it off or replaced it with a new one. Ask
          them to share the space again.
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

export { SpaceLinkUnavailable };
