import { DocumentListScope } from "@shared/index";
import Link from "next/link";
import { type FC } from "react";
import { DOCUMENTS_PAGE_SIZE } from "../../constants/constants";
import { type DocumentListItem, type DocumentsTab } from "../../types/types";
import { RecentDocumentRow } from "../recent-document-row/recent-document-row";
import { DisabledLink, SectionHeading } from "~/libs/components/components";
import { type Collaborator } from "~/libs/types/types";

const HEADING_ID = "recent-heading";

type Properties = {
  tab: DocumentsTab;
  documents: readonly DocumentListItem[];
  // The signed-in user, the owner of those of these documents that are the
  // user's own.
  owner: Collaborator;
  // How many documents the list holds (`total`), and the table view of the
  // same list, first page.
  total: number;
  tablePath: string;
};

// The card view: the tab's most recently edited documents, newest first;
// on Trash the most recently deleted, which is the order of that list. The
// design's "Pinned" section above it is left out until documents can be
// pinned. Like the list it shows only the first eight; with more, a link
// under them opens all of them in the table with the same filters, order
// and search (ADR-0012, decision 8).
const RecentDocuments: FC<Properties> = ({
  tab,
  documents,
  owner,
  total,
  tablePath,
}) => {
  return (
    <section aria-labelledby={HEADING_ID}>
      <div className="flex items-baseline justify-between pb-2.5">
        <SectionHeading id={HEADING_ID}>
          {tab === DocumentListScope.TRASHED
            ? "Recently deleted"
            : "Recently edited"}
        </SectionHeading>
        {/* The activity history has no screen yet. */}
        <DisabledLink className="text-[12.5px] text-muted-foreground">
          Activity
        </DisabledLink>
      </div>
      <ul className="overflow-hidden rounded-lg border">
        {documents.map((document) => (
          <RecentDocumentRow
            key={document.id}
            tab={tab}
            document={document}
            owner={owner}
          />
        ))}
      </ul>
      {total > DOCUMENTS_PAGE_SIZE && (
        <Link
          href={tablePath}
          className="mt-3 inline-block rounded-sm text-[12.5px] text-foreground-700 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {`Show all ${String(total)} in table`}
        </Link>
      )}
    </section>
  );
};

export { RecentDocuments };
