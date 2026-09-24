import Link from "next/link";
import { type FC, type ReactNode } from "react";
import {
  EDITOR_RECENT_DOCUMENTS,
  NEW_DOCUMENT,
} from "../../constants/constants";
import { getEditorDocument } from "../../helpers/helpers";
import { type EditorDocument } from "../../types/types";
import { DraftDocumentTitle } from "../draft-document-title/draft-document-title";
import { DisabledLink } from "~/libs/components/components";
import { AppRoute } from "~/libs/enums/enums";
import { getDocumentPath } from "~/libs/helpers/helpers";

type Properties = {
  // The page open in the editor: one of the documents, or the new draft,
  // which is listed first as the newest.
  current: { kind: "document"; id: EditorDocument["id"] } | { kind: "draft" };
};

const LABEL_ID = "recent-documents-label";

const ITEM_CLASS = "block rounded-lg px-2.5 py-[9px]";
const FOCUS_CLASS =
  "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const TITLE_CLASS = "block truncate text-[13px] leading-[normal]";
const DATE_CLASS = "block pt-0.5 text-[11.5px] leading-[normal]";

type ItemProperties = {
  title: ReactNode;
  editedLabel: string;
};

// The open page: the design's filled item.
const CurrentItem: FC<ItemProperties & { href: string }> = ({
  href,
  title,
  editedLabel,
}) => {
  return (
    <Link
      href={href}
      aria-current="page"
      className={`${ITEM_CLASS} ${FOCUS_CLASS} bg-sidebar-accent`}
    >
      <span className={`${TITLE_CLASS} font-medium text-foreground`}>
        {title}
      </span>
      {/* muted-foreground is 4.3:1 on the active fill; 600 is the next
          step that clears 4.5:1. */}
      <span className={`${DATE_CLASS} text-foreground-600`}>{editedLabel}</span>
    </Link>
  );
};

const ItemText: FC<ItemProperties> = ({ title, editedLabel }) => {
  return (
    <>
      <span className={`${TITLE_CLASS} text-foreground-700`}>{title}</span>
      <span className={`${DATE_CLASS} text-muted-foreground`}>
        {editedLabel}
      </span>
    </>
  );
};

// The editor's own sidebar section. The open document (or the new draft) is
// the current page; the other documents that have a page are plain links,
// and the rest are shown as unavailable links. "Recent" names the nav but is
// not a heading, so the first heading on the page is the document's own
// title.
const RecentDocumentsNav: FC<Properties> = ({ current }) => {
  return (
    <nav aria-labelledby={LABEL_ID}>
      <p
        id={LABEL_ID}
        className="px-1.5 pb-2 text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase"
      >
        Recent
      </p>
      <ul className="flex flex-col gap-px">
        {current.kind === "draft" && (
          <li>
            <CurrentItem
              href={AppRoute.NEW_DOCUMENT}
              title={<DraftDocumentTitle />}
              editedLabel={NEW_DOCUMENT.recentLabel}
            />
          </li>
        )}
        {EDITOR_RECENT_DOCUMENTS.map((document) => {
          const isCurrent =
            current.kind === "document" && document.id === current.id;
          const hasPage = getEditorDocument(document.id) !== null;

          return (
            <li key={document.id}>
              {isCurrent && (
                <CurrentItem
                  href={getDocumentPath(document.id)}
                  title={document.title}
                  editedLabel={document.editedLabel}
                />
              )}
              {!isCurrent && hasPage && (
                <Link
                  href={getDocumentPath(document.id)}
                  className={`${ITEM_CLASS} ${FOCUS_CLASS}`}
                >
                  <ItemText
                    title={document.title}
                    editedLabel={document.editedLabel}
                  />
                </Link>
              )}
              {!isCurrent && !hasPage && (
                <DisabledLink className={ITEM_CLASS}>
                  <ItemText
                    title={document.title}
                    editedLabel={document.editedLabel}
                  />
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
