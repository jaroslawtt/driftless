import { type FC } from "react";
import { RECENT_DOCUMENTS } from "../../constants/constants";
import { RecentDocumentRow } from "../recent-document-row/recent-document-row";
import { DisabledLink, SectionHeading } from "~/libs/components/components";

const HEADING_ID = "recent-heading";

const RecentDocuments: FC = () => {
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
        {RECENT_DOCUMENTS.map((document) => (
          <RecentDocumentRow key={document.id} document={document} />
        ))}
      </ul>
    </section>
  );
};

export { RecentDocuments };
