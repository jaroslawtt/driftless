import { type DocumentListSortValue } from "@shared/index";
import Link from "next/link";
import { type FC } from "react";
import {
  DOCUMENTS_PAGE_SIZE,
  DOCUMENTS_SORT_KEYS,
  DOCUMENTS_SORTS,
} from "../../constants/constants";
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
  // The list's order, which the section heading names.
  sort: DocumentListSortValue;
  // How many documents the list holds (`total`), and the table view of the
  // same list, first page.
  total: number;
  tablePath: string;
};

// The card view: the tab's first documents in the list's order, the most
// recently edited by default, on Trash the most recently deleted. The
// heading names the order's key, not its direction: "Recently edited",
// "Recently created", "By title", "Recently deleted" (ADR-0012, decision
// 8). The design's "Pinned" section above it is left out until documents
// can be pinned. Like the list it shows only the first eight; with more, a
// link under them opens all of them in the table with the same filters,
// order and search.
const RecentDocuments: FC<Properties> = ({
  tab,
  documents,
  owner,
  sort,
  total,
  tablePath,
}) => {
  return (
    <section aria-labelledby={HEADING_ID}>
      <div className="flex items-baseline justify-between pb-2.5">
        <SectionHeading id={HEADING_ID}>
          {DOCUMENTS_SORT_KEYS[DOCUMENTS_SORTS[sort].key].heading}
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
