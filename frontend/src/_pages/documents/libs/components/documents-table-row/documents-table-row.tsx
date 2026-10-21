import Link from "next/link";
import { type FC } from "react";
import { DOCUMENTS_TAB_ACTIONS } from "../../constants/constants";
import {
  type DocumentListItem,
  type DocumentsColumn,
  type DocumentsTab,
} from "../../types/types";
import { DocumentRowMenu } from "../document-row-menu/document-row-menu";
import { SharedByLabel } from "../shared-by-label/shared-by-label";
import { Icon } from "~/libs/components/components";
import { Checkbox, TableCell, TableRow } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const CELL_CLASS = "py-0 pr-0 pl-3.5";
const TEXT_CELL_CLASS = cn(CELL_CLASS, "text-[12.5px] text-foreground-600");

const getEditedText = ({ sharing, editedLabel }: DocumentListItem): string => {
  return sharing === null ? `${editedLabel} · You` : editedLabel;
};

type Properties = {
  tab: DocumentsTab;
  document: DocumentListItem;
  // The columns the table shows besides the selection, "Name" and the
  // actions, in its order (Columns, ADR-0012, decision 7).
  columns: readonly DocumentsColumn[];
  isSelected: boolean;
  onSelectedChange: (id: DocumentListItem["id"], isSelected: boolean) => void;
};

// Versions is the document's own version number: every save raises it by
// one. On the user's own document "Last edited" names the editor as "You":
// the list does not say who saved last, and before sharing only the owner
// could. A document shared with the user shows only the time: its last
// editor may be anyone with access. On Trash the column is "Deleted": when
// the document was moved there, and under it when it will be deleted
// forever. "Created" is when the document was created. A column the table
// hides has no cell. The last cell holds the row's "…" menu with the tab's actions;
// on "Shared with me", which has none, there is no such cell.
const DocumentsTableRow: FC<Properties> = ({
  tab,
  document,
  columns,
  isSelected,
  onSelectedChange,
}) => {
  const titleClass = cn("truncate text-[13.5px]", isSelected && "font-medium");

  return (
    <TableRow
      data-state={isSelected ? "selected" : undefined}
      className="group/row h-[52px] border-muted data-[state=selected]:bg-row-selected"
    >
      <TableCell className={CELL_CLASS}>
        <Checkbox
          aria-label={`Select ${document.title}`}
          checked={isSelected}
          onCheckedChange={(checked) => {
            onSelectedChange(document.id, checked === true);
          }}
          className="size-[15px]"
        />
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
              "rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
            )}
          >
            {document.title}
          </Link>
        </div>
      </TableCell>
      {columns.includes("shared-by") && (
        <TableCell className={TEXT_CELL_CLASS}>
          {document.sharing !== null && (
            <SharedByLabel sharing={document.sharing} />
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
          <DocumentRowMenu
            tab={tab}
            document={document}
            className="opacity-0 group-hover/row:opacity-100 group-data-[state=selected]/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          />
        </TableCell>
      )}
    </TableRow>
  );
};

export { DocumentsTableRow };
