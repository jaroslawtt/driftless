import Link from "next/link";
import { type FC, type ReactNode } from "react";
import { ArchivedBadge } from "../archived-badge/archived-badge";
import { CollaboratorPresence } from "../collaborator-presence/collaborator-presence";
import { DocumentCommentsButton } from "../document-comments-panel/document-comments-button";
import { DocumentOptionsMenu } from "../document-options-menu/document-options-menu";
import { DocumentVersionHistory } from "../document-version-history/document-version-history";
import { DraftBadge } from "../draft-badge/draft-badge";
import { SaveStatus } from "../save-status/save-status";
import { ShareDialog } from "../share-dialog/share-dialog";
import { ViewOnlyBadge } from "../view-only-badge/view-only-badge";
import { AppRoute } from "~/libs/enums/enums";

type Properties = {
  // The last breadcrumb: the document's name, as text or as a component
  // that follows a name being typed.
  title: ReactNode;
  // The document is in Trash (ADR-0011): read-only, no connection.
  isTrashed?: boolean;
};

// Breadcrumbs back to Documents, the Draft badge and the save state — or
// "View only" for a member who may only read — (all from
// DocumentSaveProvider, which the page puts around the top bar), who has the
// document open now (CollaboratorPresence, from the room's presence), Share
// with its dialog (the owner's, once the document exists), the version
// history panel (DocumentVersionHistory, a stored document's), the Comment
// button (DocumentCommentsButton, whose panel sits beside the text) and More options
// (DocumentOptionsMenu: the owner's Archive or Unarchive and Move to Trash).
// An archived document shows "Archived" after the breadcrumb. A document
// in Trash has no connection, so no save state, presence, Share or menu:
// only the breadcrumb, and the page's Trash banner below.
const EditorTopBar: FC<Properties> = ({ title, isTrashed = false }) => {
  return (
    <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b px-5">
      <div className="flex min-w-0 items-center gap-2">
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex min-w-0 items-center gap-2">
            <li className="shrink-0">
              <Link
                href={AppRoute.ROOT}
                className="rounded-sm text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                Documents
              </Link>
            </li>
            <li className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="text-[13px] text-foreground-300"
              >
                /
              </span>
              <span
                aria-current="page"
                className="truncate text-[13.5px] font-medium"
              >
                {title}
              </span>
            </li>
          </ol>
        </nav>
        <DraftBadge />
        <ArchivedBadge />
      </div>

      {!isTrashed && (
        <div className="flex shrink-0 items-center gap-2.5">
          <SaveStatus />
          <ViewOnlyBadge />
          <CollaboratorPresence />
          <ShareDialog />
          <DocumentVersionHistory />
          <DocumentCommentsButton />
          <DocumentOptionsMenu />
        </div>
      )}
    </header>
  );
};

export { EditorTopBar };
