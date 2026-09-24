import Link from "next/link";
import { type FC, type ReactNode } from "react";
import { CollaboratorAvatars, Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { AppRoute } from "~/libs/enums/enums";
import { type Collaborator } from "~/libs/types/types";

type Properties = {
  // The last breadcrumb: the document's name, as text or as a component
  // that follows a name being typed.
  title: ReactNode;
  // A document that has never been saved is marked "Draft".
  isDraft: boolean;
  savedLabel: string;
  collaborators: readonly (Collaborator & { name: string })[];
};

const LIST_FORMAT = new Intl.ListFormat("en", { type: "conjunction" });

// Breadcrumbs back to Documents, the save state, who has the document open,
// and Share / More options, which do nothing yet. "Shared with …" is read
// out only when someone besides the owner is there: a draft only you have
// seen is shared with nobody.
const EditorTopBar: FC<Properties> = ({
  title,
  isDraft,
  savedLabel,
  collaborators,
}) => {
  const sharedWith =
    collaborators.length > 1
      ? LIST_FORMAT.format(collaborators.map(({ name }) => name))
      : null;

  return (
    <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b px-5">
      <div className="flex min-w-0 items-center gap-2">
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
                {title}
              </span>
            </li>
          </ol>
        </nav>
        {isDraft && (
          <span className="inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px] text-foreground-600">
            Draft
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <span className="text-[12.5px] text-muted-foreground">
          {savedLabel}
        </span>
        <CollaboratorAvatars collaborators={collaborators} size="md" />
        {sharedWith !== null && (
          <span className="sr-only">{`Shared with ${sharedWith}`}</span>
        )}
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
