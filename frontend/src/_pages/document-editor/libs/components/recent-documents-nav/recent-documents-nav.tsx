"use client";
import Link from "next/link";
import { type FC, type ReactNode } from "react";
import { NEW_DOCUMENT } from "../../constants/constants";
import { type EditorRecentDocument } from "../../types/types";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { DraftDocumentTitle } from "../draft-document-title/draft-document-title";
import { getDocumentPath } from "~/libs/helpers/helpers";

type Properties = {
  // The page open in the editor: a document, or the new draft at its own URL
  // (with its draft id), listed first. Once its first edit has created the
  // document, the draft's item leads to the document's own address and is
  // no longer marked a draft.
  current:
    | ({ kind: "document" } & EditorRecentDocument)
    | { kind: "draft"; href: string };
  // The user's most recently edited documents, newest first, from
  // GET /documents when the page was drawn.
  documents: readonly EditorRecentDocument[];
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

const OtherItem: FC<ItemProperties & { href: string }> = ({
  href,
  title,
  editedLabel,
}) => {
  return (
    <Link
      href={href}
      className={`${ITEM_CLASS} ${FOCUS_CLASS} group transition-colors hover:bg-sidebar-accent`}
    >
      <span className={`${TITLE_CLASS} text-foreground-700`}>{title}</span>
      {/* muted-foreground is 4.3:1 on the hover fill; 600 clears 4.5:1
          there as on the white sidebar. */}
      <span
        className={`${DATE_CLASS} text-muted-foreground group-hover:text-foreground-600`}
      >
        {editedLabel}
      </span>
    </Link>
  );
};

// The editor's own sidebar section, inside DocumentSaveProvider: the user's
// most recently edited documents, each a link to its page. The open
// document is the current page, marked where the list has it; one edited
// before the list's last entry is added on top, so the open page is always
// there. On a new draft the draft's item is on top, above the list. "Recent"
// names the nav but is not a heading, so the first heading on the page is
// the document's own title.
const RecentDocumentsNav: FC<Properties> = ({ current, documents }) => {
  const { document: saved } = useDocumentSave();
  const isCurrentListed =
    current.kind === "document" &&
    documents.some(({ id }) => id === current.id);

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
              href={saved === null ? current.href : getDocumentPath(saved.id)}
              title={<DraftDocumentTitle />}
              editedLabel={
                saved === null
                  ? NEW_DOCUMENT.recentLabel
                  : NEW_DOCUMENT.createdRecentLabel
              }
            />
          </li>
        )}
        {current.kind === "document" && !isCurrentListed && (
          <li>
            <CurrentItem
              href={current.href}
              title={current.title}
              editedLabel={current.editedLabel}
            />
          </li>
        )}
        {documents.map((document) => {
          return (
            <li key={document.id}>
              {current.kind === "document" && document.id === current.id ? (
                <CurrentItem
                  href={current.href}
                  title={current.title}
                  editedLabel={current.editedLabel}
                />
              ) : (
                <OtherItem
                  href={document.href}
                  title={document.title}
                  editedLabel={document.editedLabel}
                />
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

export { RecentDocumentsNav };
