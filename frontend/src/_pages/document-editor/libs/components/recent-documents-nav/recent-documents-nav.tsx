import Link from "next/link";
import { type FC } from "react";
import { EDITOR_RECENT_DOCUMENTS } from "../../constants/constants";
import { type EditorDocument } from "../../types/types";
import { DisabledLink } from "~/libs/components/components";
import { getDocumentPath } from "~/libs/helpers/helpers";

type Properties = {
  activeDocumentId: EditorDocument["id"];
};

const LABEL_ID = "recent-documents-label";

const ITEM_CLASS = "block rounded-lg px-2.5 py-[9px]";
const TITLE_CLASS = "block truncate text-[13px] leading-[normal]";
const DATE_CLASS = "block pt-0.5 text-[11.5px] leading-[normal]";

// The editor's own sidebar section. The open document is the current page;
// the others are shown as unavailable links, since they have no page yet.
// "Recent" names the nav but is not a heading, so the first heading on the
// page is the document's own title.
const RecentDocumentsNav: FC<Properties> = ({ activeDocumentId }) => {
  return (
    <nav aria-labelledby={LABEL_ID}>
      <p
        id={LABEL_ID}
        className="px-1.5 pb-2 text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase"
      >
        Recent
      </p>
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
                  <span
                    className={`${TITLE_CLASS} font-medium text-foreground`}
                  >
                    {document.title}
                  </span>
                  {/* muted-foreground is 4.3:1 on the active fill; 600 is
                      the next step that clears 4.5:1. */}
                  <span className={`${DATE_CLASS} text-foreground-600`}>
                    {document.editedLabel}
                  </span>
                </Link>
              ) : (
                <DisabledLink className={ITEM_CLASS}>
                  <span className={`${TITLE_CLASS} text-foreground-700`}>
                    {document.title}
                  </span>
                  <span className={`${DATE_CLASS} text-muted-foreground`}>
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
