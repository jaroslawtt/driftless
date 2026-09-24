import Link from "next/link";
import { type FC } from "react";
import { EDITOR_RECENT_DOCUMENTS } from "../../constants/constants";
import { type EditorDocument } from "../../types/types";
import { DisabledLink, SectionHeading } from "~/libs/components/components";
import { getDocumentPath } from "~/libs/helpers/helpers";

type Properties = {
  activeDocumentId: EditorDocument["id"];
};

const HEADING_ID = "recent-documents-heading";

const ITEM_CLASS = "block rounded-lg px-2.5 py-[9px]";

// The editor's own sidebar section. The open document is the current page;
// the others are shown as unavailable links, since they have no page yet.
const RecentDocumentsNav: FC<Properties> = ({ activeDocumentId }) => {
  return (
    <nav aria-labelledby={HEADING_ID}>
      <SectionHeading id={HEADING_ID} className="px-1.5 pb-2">
        Recent
      </SectionHeading>
      <ul className="flex flex-col gap-px">
        {EDITOR_RECENT_DOCUMENTS.map((document) => {
          return (
            <li key={document.id}>
              {document.id === activeDocumentId ? (
                <Link
                  href={getDocumentPath(document.id)}
                  aria-current="page"
                  className={`${ITEM_CLASS} bg-sidebar-accent outline-none focus-visible:ring-3 focus-visible:ring-ring/50`}
                >
                  <span className="block truncate text-[13px] font-medium text-foreground">
                    {document.title}
                  </span>
                  <span className="block pt-0.5 text-[11.5px] text-muted-foreground">
                    {document.editedLabel}
                  </span>
                </Link>
              ) : (
                <DisabledLink className={ITEM_CLASS}>
                  <span className="block truncate text-[13px] text-foreground-700">
                    {document.title}
                  </span>
                  <span className="block pt-0.5 text-[11.5px] text-muted-foreground">
                    {document.editedLabel}
                  </span>
                </DisabledLink>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

export { RecentDocumentsNav };
