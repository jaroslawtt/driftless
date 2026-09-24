"use client";

import { type FC, useCallback, useState } from "react";
import { TABLE_DOCUMENTS } from "../../constants/constants";
import { type TableDocument } from "../../types/types";
import { DocumentsSelectionBar } from "../documents-selection-bar/documents-selection-bar";
import { DocumentsTableRow } from "../documents-table-row/documents-table-row";
import { Icon } from "../icon/icon";
import {
  Checkbox,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type DocumentId = TableDocument["id"];

const ALL_IDS: readonly DocumentId[] = TABLE_DOCUMENTS.map(({ id }) => id);

const HEAD_CLASS =
  "h-[38px] py-0 pr-0 pl-3.5 text-[11.5px] font-medium text-muted-foreground";

const getSelectAllState = (
  selectedCount: number,
): boolean | "indeterminate" => {
  if (selectedCount === 0) {
    return false;
  }

  return selectedCount === ALL_IDS.length ? true : "indeterminate";
};

// The one client component on the page: row selection is its only state.
// "Select all" clears the selection once every row is selected, and shows
// the mixed state while only some are.
const DocumentsTable: FC = () => {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<DocumentId>>(
    () => new Set(),
  );

  const handleSelectAllChange = useCallback((): void => {
    setSelectedIds((current) => {
      return current.size === ALL_IDS.length ? new Set() : new Set(ALL_IDS);
    });
  }, []);

  const handleRowSelectedChange = useCallback(
    (id: DocumentId, isSelected: boolean): void => {
      setSelectedIds((current) => {
        const next = new Set(current);

        if (isSelected) {
          next.add(id);
        } else {
          next.delete(id);
        }

        return next;
      });
    },
    [],
  );

  return (
    <>
      {/* A fixed-height slot for the selection bar, so selecting the first
          row does not push the table down under the pointer. The status
          line is always in the DOM: a live region added together with its
          text is often not announced, so it exists empty and then changes. */}
      <div className="h-[52px]">
        <p role="status" className="sr-only">
          {selectedIds.size > 0 ? `${selectedIds.size} selected` : ""}
        </p>
        {selectedIds.size > 0 && (
          <DocumentsSelectionBar selectedCount={selectedIds.size} />
        )}
      </div>
      <div className="overflow-hidden rounded-lg border">
        <Table aria-label="All documents" className="table-fixed">
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead scope="col" className={cn(HEAD_CLASS, "w-[29px]")}>
                <Checkbox
                  aria-label="Select all documents"
                  checked={getSelectAllState(selectedIds.size)}
                  onCheckedChange={handleSelectAllChange}
                  className="size-[15px]"
                />
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASS}>
                Name
              </TableHead>
              <TableHead scope="col" className={cn(HEAD_CLASS, "w-[110px]")}>
                Space
              </TableHead>
              <TableHead scope="col" className={cn(HEAD_CLASS, "w-[118px]")}>
                Shared with
              </TableHead>
              <TableHead
                scope="col"
                className={cn(HEAD_CLASS, "w-[90px] text-right")}
              >
                Versions
              </TableHead>
              <TableHead
                scope="col"
                aria-sort="descending"
                className={cn(HEAD_CLASS, "w-[170px] text-foreground")}
              >
                <span className="flex items-center gap-[5px]">
                  Last edited
                  <Icon
                    name="chevronDown"
                    strokeWidth={2.4}
                    className="size-3"
                  />
                </span>
              </TableHead>
              <TableHead scope="col" className={cn(HEAD_CLASS, "w-[52px]")}>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {TABLE_DOCUMENTS.map((document) => (
              <DocumentsTableRow
                key={document.id}
                document={document}
                isSelected={selectedIds.has(document.id)}
                onSelectedChange={handleRowSelectedChange}
              />
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
};

export { DocumentsTable };
