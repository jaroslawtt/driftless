import { type FC } from "react";
import { PINNED_DOCUMENTS } from "../../constants/constants";
import { PinnedDocumentCard } from "../pinned-document-card/pinned-document-card";
import { SectionHeading } from "../section-heading/section-heading";

const HEADING_ID = "pinned-heading";

const PinnedDocuments: FC = () => {
  return (
    <section aria-labelledby={HEADING_ID} className="pb-[26px]">
      <SectionHeading id={HEADING_ID} className="pb-2.5">
        Pinned
      </SectionHeading>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PINNED_DOCUMENTS.map((document) => (
          <PinnedDocumentCard key={document.id} document={document} />
        ))}
      </div>
    </section>
  );
};

export { PinnedDocuments };
