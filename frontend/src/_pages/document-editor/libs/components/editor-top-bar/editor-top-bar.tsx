import Link from "next/link";
import { type FC } from "react";
import { type EditorDocument } from "../../types/types";
import { CollaboratorAvatars, Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";

type Properties = {
  document: EditorDocument;
};

const LIST_FORMAT = new Intl.ListFormat("en", { type: "conjunction" });

// Breadcrumbs back to Documents, the save state, who the document is shared
// with, and Share / More options, which do nothing yet.
const EditorTopBar: FC<Properties> = ({ document }) => {
  const sharedWith = LIST_FORMAT.format(
    document.collaborators.map(({ name }) => name),
  );

  return (
    <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b px-5">
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex min-w-0 items-center gap-2">
          <li className="shrink-0">
            <Link
              href={AppRoute.ROOT}
              className="rounded-sm text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              Documents
            </Link>
          </li>
          <li className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="text-[13px] text-foreground-300"
            >
              /
            </span>
            <span
              aria-current="page"
              className="truncate text-[13.5px] font-medium"
            >
              {document.title}
            </span>
          </li>
        </ol>
      </nav>

      <div className="flex shrink-0 items-center gap-2.5">
        <span className="text-[12.5px] text-muted-foreground">
          {document.savedLabel}
        </span>
        <CollaboratorAvatars collaborators={document.collaborators} size="md" />
        <span className="sr-only">{`Shared with ${sharedWith}`}</span>
        <Button
          type="button"
          variant="outline"
          aria-disabled="true"
          className="h-[30px] px-3 text-[12.5px] text-foreground-700"
        >
          Share
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="More options"
          aria-disabled="true"
          className="size-[30px] text-foreground-600"
        >
          <Icon name="more" className="size-[15px]" />
        </Button>
      </div>
    </header>
  );
};

export { EditorTopBar };
