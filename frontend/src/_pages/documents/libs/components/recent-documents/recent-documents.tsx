import { DocumentListScope } from "@shared/index";
import { type FC } from "react";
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
};

// The card view: the tab's most recently edited documents, newest first;
// on Trash the most recently deleted, which is the order of that list. The
// design's "Pinned" section above it is left out until documents can be
// pinned.
const RecentDocuments: FC<Properties> = ({ tab, documents, owner }) => {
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
    </section>
  );
};

export { RecentDocuments };
