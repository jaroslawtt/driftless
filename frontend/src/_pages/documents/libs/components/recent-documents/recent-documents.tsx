import { type FC } from "react";
import { type DocumentListItem } from "../../types/types";
import { RecentDocumentRow } from "../recent-document-row/recent-document-row";
import { DisabledLink, SectionHeading } from "~/libs/components/components";
import { type Collaborator } from "~/libs/types/types";

const HEADING_ID = "recent-heading";

type Properties = {
  documents: readonly DocumentListItem[];
  // The signed-in user, the owner of those of these documents that are the
  // user's own.
  owner: Collaborator;
};

// The card view: the tab's most recently edited documents, newest first.
// The design's "Pinned" section above it is left out until documents can be
// pinned.
const RecentDocuments: FC<Properties> = ({ documents, owner }) => {
  return (
    <section aria-labelledby={HEADING_ID}>
      <div className="flex items-baseline justify-between pb-2.5">
        <SectionHeading id={HEADING_ID}>Recently edited</SectionHeading>
        {/* The activity history has no screen yet. */}
        <DisabledLink className="text-[12.5px] text-muted-foreground">
          Activity
        </DisabledLink>
      </div>
      <ul className="overflow-hidden rounded-lg border">
        {documents.map((document) => (
          <RecentDocumentRow
            key={document.id}
            document={document}
            owner={owner}
          />
        ))}
      </ul>
    </section>
  );
};

export { RecentDocuments };
