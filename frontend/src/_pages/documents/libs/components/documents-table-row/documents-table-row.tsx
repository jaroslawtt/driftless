import Link from "next/link";
import { type FC } from "react";
import { DOCUMENTS_TAB_ACTIONS } from "../../constants/constants";
import {
  type DocumentListItem,
  type DocumentsColumn,
  type DocumentsTab,
} from "../../types/types";
import { DocumentRowMenu } from "../document-row-menu/document-row-menu";
import { SharedBadge } from "../shared-badge/shared-badge";
import { SharedByLabel } from "../shared-by-label/shared-by-label";
import { UnsentChangesBadge } from "../unsent-changes-badge/unsent-changes-badge";
import { CollaboratorAvatars, Icon } from "~/libs/components/components";
import { Checkbox, TableCell, TableRow } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";
import { type Collaborator } from "~/libs/types/types";

const CELL_CLASS = "py-0 pr-0 pl-3.5";
const TEXT_CELL_CLASS = cn(CELL_CLASS, "text-[12.5px] text-foreground-600");

const getEditedText = ({ sharing, editedLabel }: DocumentListItem): string => {
  return sharing === null ? `${editedLabel} · You` : editedLabel;
};

type Properties = {
  tab: DocumentsTab;
  document: DocumentListItem;
  // The signed-in user's avatar, for "Owner" on the user's own documents.
  owner: Collaborator;
  // The columns the table shows besides the selection, "Name" and the
  // actions, in its order (Columns, ADR-0012, decision 7).
  columns: readonly DocumentsColumn[];
  isSelected: boolean;
  onSelectedChange: (id: DocumentListItem["id"], isSelected: boolean) => void;
};

// "Owner" says whose the document is (ADR-0013, decision 4): on the user's
// own the user's avatar and "You", the word "Last edited" uses for the
// user; on one shared with the user its owner's avatar, email and the
// user's role. A shared document's title is followed by the "Shared" badge,
// outside the link and kept whole while the title is cut, whether "Owner"
// shows or not; so is "Unsent changes" (ADR-0014, decision 9), after it. Versions is the document's own version number: every save
// raises it by one. On the user's own document "Last edited" names the
// editor as "You":
// the list does not say who saved last, and before sharing only the owner
// could. A document shared with the user shows only the time: its last
// editor may be anyone with access. On Trash the column is "Deleted": when
// the document was moved there, and under it when it will be deleted
// forever. "Created" is when the document was created. A column the table
// hides has no cell. The last cell holds the row's "…" menu with the tab's
// actions, if the tab has any. A document shared with the user has neither
// the selection checkbox nor the "…" menu (ADR-0013, decision 5): a member
// neither archives nor trashes it, and every action of the selection bar
// would be refused. Its cells stay, empty, so the columns line up.
const DocumentsTableRow: FC<Properties> = ({
  tab,
  document,
  owner,
  columns,
  isSelected,
  onSelectedChange,
}) => {
  const titleClass = cn("truncate text-[13.5px]", isSelected && "font-medium");
  const isOwn = document.sharing === null;

  return (
    <TableRow
      data-state={isSelected ? "selected" : undefined}
      className="group/row h-[52px] border-muted data-[state=selected]:bg-row-selected"
    >
      <TableCell className={CELL_CLASS}>
        {isOwn && (
          <Checkbox
            aria-label={`Select ${document.title}`}
            checked={isSelected}
            onCheckedChange={(checked) => {
              onSelectedChange(document.id, checked === true);
            }}
            className="size-[15px]"
          />
        )}
      </TableCell>
      <TableCell className={CELL_CLASS}>
        <div className="flex min-w-0 items-center gap-2.5">
          <Icon
            name="file"
            strokeWidth={1.8}
            className="size-4 shrink-0 text-foreground-400"
          />
          <Link
            href={document.href}
            className={cn(
              titleClass,
              "min-w-0 rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
            )}
          >
            {document.title}
          </Link>
          {document.sharing !== null && <SharedBadge />}
          <UnsentChangesBadge documentId={document.id} />
        </div>
      </TableCell>
      {columns.includes("owner") && (
        <TableCell className={TEXT_CELL_CLASS}>
          {document.sharing === null ? (
            <span className="flex items-center gap-2">
              <CollaboratorAvatars
                collaborators={[owner]}
                isOnSelectedRow={isSelected}
              />
              You
            </span>
          ) : (
            <SharedByLabel
              sharing={document.sharing}
              isOnSelectedRow={isSelected}
            />
          )}
        </TableCell>
      )}
      {columns.includes("versions") && (
        <TableCell className={cn(TEXT_CELL_CLASS, "text-right")}>
          {document.version}
        </TableCell>
      )}
      {columns.includes("created") && (
        <TableCell className={cn(TEXT_CELL_CLASS, "truncate")}>
          {document.createdLabel}
        </TableCell>
      )}
      {columns.includes("edited") && (
        <TableCell className={TEXT_CELL_CLASS}>
          {document.trash === null ? (
            getEditedText(document)
          ) : (
            <span className="flex flex-col">
              <span className="truncate">{document.trash.deletedLabel}</span>
              <span className="truncate text-[11.5px] text-muted-foreground">
                {document.trash.purgeLabel}
              </span>
            </span>
          )}
        </TableCell>
      )}
      {DOCUMENTS_TAB_ACTIONS[tab].length > 0 && (
        <TableCell className="py-0 pr-3.5 pl-3.5">
          {/* The design shows it only on selected rows. Here it also shows
              on hover, on keyboard focus, while its menu is open, and
              always on a device that cannot hover (touch), where hover
              would never reveal it. */}
          {isOwn && (
            <DocumentRowMenu
              tab={tab}
              document={document}
              className="opacity-0 group-hover/row:opacity-100 group-data-[state=selected]/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            />
          )}
        </TableCell>
      )}
    </TableRow>
  );
};

export { DocumentsTableRow };
