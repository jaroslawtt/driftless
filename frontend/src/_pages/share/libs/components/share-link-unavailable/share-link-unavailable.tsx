import Link from "next/link";
import { type FC } from "react";
import { Button } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";

// A share link that no longer works: unknown token, or the owner turned the
// link off or replaced it. Drawn by the page and by the invitation after
// "Open document". The page answers 200, not 404: the page only informs, and
// with 256-bit tokens a status code tells a guesser nothing worth hiding.
const ShareLinkUnavailable: FC = () => {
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

export { ShareLinkUnavailable };
