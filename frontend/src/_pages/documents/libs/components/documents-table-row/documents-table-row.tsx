import Link from "next/link";
import { type FC } from "react";
import { type TableDocument } from "../../types/types";
import { DocumentStatusLabel } from "../document-status-label/document-status-label";
import { SpaceLabel } from "../space-label/space-label";
import {
  CollaboratorAvatars,
  DisabledLink,
  Icon,
} from "~/libs/components/components";
import { Button, Checkbox, TableCell, TableRow } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const CELL_CLASS = "py-0 pr-0 pl-3.5";
const TEXT_CELL_CLASS = cn(CELL_CLASS, "text-[12.5px] text-foreground-600");

type Properties = {
  document: TableDocument;
  isSelected: boolean;
  onSelectedChange: (id: TableDocument["id"], isSelected: boolean) => void;
};

const getSharedWithLabel = (count: number): string => {
  return `Shared with ${count} ${count === 1 ? "person" : "people"}`;
};

const DocumentsTableRow: FC<Properties> = ({
  document,
  isSelected,
  onSelectedChange,
}) => {
  const sharedWithCount =
    document.collaborators.length + document.overflowCount;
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
          {/* Only a document with a page opens; the rest stay unavailable. */}
          {document.href === null ? (
            <DisabledLink className={titleClass}>{document.title}</DisabledLink>
          ) : (
            <Link
              href={document.href}
              className={cn(
                titleClass,
                "rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
              )}
            >
              {document.title}
            </Link>
          )}
          {document.status && <DocumentStatusLabel status={document.status} />}
          {document.commentCount !== null && (
            <span className="inline-flex shrink-0 items-center gap-[5px] text-[11.5px] text-muted-foreground">
              <Icon name="comment" className="size-3" />
              <span aria-hidden="true">{document.commentCount}</span>
              <span className="sr-only">{`${document.commentCount} comments`}</span>
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className={CELL_CLASS}>
        <SpaceLabel space={document.space} />
      </TableCell>
      <TableCell className={CELL_CLASS}>
        <CollaboratorAvatars
          collaborators={document.collaborators}
          overflowCount={document.overflowCount}
          isOnSelectedRow={isSelected}
        />
        <span className="sr-only">{getSharedWithLabel(sharedWithCount)}</span>
      </TableCell>
      <TableCell className={cn(TEXT_CELL_CLASS, "text-right")}>
        {document.versions}
      </TableCell>
      <TableCell className={TEXT_CELL_CLASS}>
        {`${document.editedLabel} · ${document.editedBy}`}
      </TableCell>
      <TableCell className="py-0 pr-3.5 pl-3.5">
        {/* The design shows it only on selected rows. Here it also shows
            on hover, on keyboard focus, and always on a device that cannot
            hover (touch), where hover would never reveal it. No menu yet. */}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`More options for ${document.title}`}
          aria-disabled="true"
          className="rounded-md text-muted-foreground opacity-0 group-hover/row:opacity-100 group-data-[state=selected]/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Icon name="more" className="size-3.5" />
        </Button>
      </TableCell>
    </TableRow>
  );
};

export { DocumentsTableRow };
