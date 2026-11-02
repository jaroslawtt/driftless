import Link from "next/link";
import { type FC, type ReactNode } from "react";
import { type DocumentListItem, type DocumentsTab } from "../../types/types";
import { DocumentRowMenu } from "../document-row-menu/document-row-menu";
import { SharedBadge } from "../shared-badge/shared-badge";
import { SharedByLabel } from "../shared-by-label/shared-by-label";
import { UnsentChangesBadge } from "../unsent-changes-badge/unsent-changes-badge";
import { CollaboratorAvatars, Icon } from "~/libs/components/components";
import { type Collaborator } from "~/libs/types/types";

type Properties = {
  tab: DocumentsTab;
  document: DocumentListItem;
  owner: Collaborator;
};

// One row of "Recently edited". The title is the link, and its ::after
// stretches over the whole row, so the row is one click target while a
// screen reader hears one link; the row shows the link's keyboard focus as
// its own ring. Where the design has the latest activity, the row shows the
// document's first lines: there is no activity history yet. On the user's
// own document the one avatar is the user's. A document shared with the
// user shows its owner's avatar, email and the user's role there, and the
// design's "Shared" badge after its title (ADR-0013, decision 4): outside
// the link, which stays the title, sharing the title's 210px, where the
// title is cut and the badge never is, so the excerpt does not move.
// The "Unsent changes" badge (ADR-0014, decision 9), after "Shared" when
// both show, shares that width the same way.
// A document in Trash shows, in the avatar's place, when it will be deleted
// forever and, in place of the edit time, when it was deleted: the order
// of that list. It is the user's own, so the avatar would add nothing.
//
// The row of the user's own document ends with its "…" menu, the tab's
// archive and Trash actions. The button is the link's sibling, not inside
// it (no control inside an <a>), and sits above the link's ::after so a
// click reaches it. It shows on hover, on keyboard focus, while its menu
// is open and always on a device that cannot hover. A document shared with
// the user has no menu (ADR-0013, decision 5): a member neither archives
// nor trashes it. An empty box of the button's size keeps its place, so
// the edit times of all rows stay in one column.
const RecentDocumentRow: FC<Properties> = ({ tab, document, owner }) => {
  const renderDetails = (): ReactNode => {
    if (document.trash !== null) {
      return (
        <>
          <span className="w-[200px] shrink-0 truncate text-right text-xs text-muted-foreground">
            {document.trash.purgeLabel}
          </span>
          <span className="w-[140px] shrink-0 truncate text-right text-xs text-muted-foreground">
            {document.trash.deletedLabel}
          </span>
        </>
      );
    }

    return (
      <>
        {document.sharing === null ? (
          <CollaboratorAvatars collaborators={[owner]} />
        ) : (
          <SharedByLabel
            sharing={document.sharing}
            className="w-[250px] shrink-0 justify-end text-xs text-muted-foreground"
          />
        )}
        <span className="w-[96px] shrink-0 text-right text-xs text-muted-foreground">
          {document.editedLabel}
        </span>
      </>
    );
  };

  return (
    <li className="group/row relative flex h-[58px] items-center gap-3.5 border-b border-muted px-4 transition-colors last:border-b-0 hover:bg-muted/50 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset">
      <Icon
        name="file"
        strokeWidth={1.8}
        className="size-4 shrink-0 text-foreground-400"
      />
      <span className="flex w-[210px] shrink-0 items-center gap-2">
        <Link
          href={document.href}
          className="min-w-0 truncate text-[13.5px] font-medium outline-none after:absolute after:inset-0"
        >
          {document.title}
        </Link>
        {document.sharing !== null && <SharedBadge />}
        <UnsentChangesBadge documentId={document.id} />
      </span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">
        {document.excerpt}
      </span>
      {renderDetails()}
      {document.sharing === null ? (
        <DocumentRowMenu
          tab={tab}
          document={document}
          className="relative z-10 -mr-1.5 shrink-0 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        />
      ) : (
        <span
          aria-hidden="true"
          data-slot="document-row-menu-placeholder"
          className="-mr-1.5 size-6 shrink-0"
        />
      )}
    </li>
  );
};

export { RecentDocumentRow };
