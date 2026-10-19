import {
  DOCUMENT_TRASH_RETENTION_DAYS,
  DocumentListScope,
} from "@shared/index";
import Link from "next/link";
import { type FC } from "react";
import { type DocumentsTab } from "../../types/types";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { getNewDocumentPath } from "~/libs/helpers/helpers";

const HEADING_ID = "documents-empty-heading";

const EMPTY_STATES = {
  [DocumentListScope.OWNED]: {
    icon: "file",
    heading: "No documents yet",
    text: "Documents you create show up here, the most recently edited first.",
    offersNewDocument: true,
  },
  [DocumentListScope.SHARED]: {
    icon: "users",
    heading: "Nothing shared with you yet",
    text: "Documents others share with you show up here, the most recently edited first.",
    offersNewDocument: false,
  },
  [DocumentListScope.ARCHIVED]: {
    icon: "archive",
    heading: "No archived documents",
    text: "Documents you archive show up here. They stay out of your other lists and can still be opened and edited.",
    offersNewDocument: false,
  },
  [DocumentListScope.TRASHED]: {
    icon: "trash",
    heading: "Trash is empty",
    text: `Documents you move to Trash show up here and are deleted forever after ${String(DOCUMENT_TRASH_RETENTION_DAYS)} days.`,
    offersNewDocument: false,
  },
} as const satisfies Record<
  DocumentsTab,
  {
    icon: string;
    heading: string;
    text: string;
    offersNewDocument: boolean;
  }
>;

type Properties = {
  tab: DocumentsTab;
};

// In place of the lists while the tab has no documents. The user's own tab
// offers the sidebar's "New document", with its own fresh draft id; the
// others offer nothing: a new document would not show up on "Shared with
// me" (a document is shared by its owner), in the archive or in Trash.
const DocumentsEmptyState: FC<Properties> = ({ tab }) => {
  const { icon, heading, text, offersNewDocument } = EMPTY_STATES[tab];

  return (
    <section
      aria-labelledby={HEADING_ID}
      className="flex flex-col items-center rounded-lg border border-dashed px-6 py-16 text-center"
    >
      <Icon
        name={icon}
        strokeWidth={1.8}
        className="size-6 text-foreground-400"
      />
      <h2 id={HEADING_ID} className="pt-3 text-[15px] font-medium">
        {heading}
      </h2>
      <p className="max-w-[320px] pt-1.5 text-[13px] text-muted-foreground">
        {text}
      </p>
      {offersNewDocument && (
        <Button
          asChild
          className="mt-5 h-9 gap-[7px] px-4 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground-600"
        >
          <Link href={getNewDocumentPath(crypto.randomUUID())}>
            <Icon name="plus" strokeWidth={2.2} className="size-3.5" />
            New document
          </Link>
        </Button>
      )}
    </section>
  );
};

export { DocumentsEmptyState };
