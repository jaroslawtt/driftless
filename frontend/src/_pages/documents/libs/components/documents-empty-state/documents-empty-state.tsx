import Link from "next/link";
import { type FC } from "react";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { getNewDocumentPath } from "~/libs/helpers/helpers";

const HEADING_ID = "documents-empty-heading";

// In place of the lists while the user has no documents. The link is the
// sidebar's "New document", with its own fresh draft id.
const DocumentsEmptyState: FC = () => {
  return (
    <section
      aria-labelledby={HEADING_ID}
      className="flex flex-col items-center rounded-lg border border-dashed px-6 py-16 text-center"
    >
      <Icon
        name="file"
        strokeWidth={1.8}
        className="size-6 text-foreground-400"
      />
      <h2 id={HEADING_ID} className="pt-3 text-[15px] font-medium">
        No documents yet
      </h2>
      <p className="max-w-[320px] pt-1.5 text-[13px] text-muted-foreground">
        Documents you create show up here, the most recently edited first.
      </p>
      <Button
        asChild
        className="mt-5 h-9 gap-[7px] px-4 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground-600"
      >
        <Link href={getNewDocumentPath(crypto.randomUUID())}>
          <Icon name="plus" strokeWidth={2.2} className="size-3.5" />
          New document
        </Link>
      </Button>
    </section>
  );
};

export { DocumentsEmptyState };
