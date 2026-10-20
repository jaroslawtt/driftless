"use client";

import { DocumentListScope } from "@shared/index";
import { type FC, useCallback, useMemo, useState } from "react";
import {
  DOCUMENTS_TAB_ACTIONS,
  DOCUMENTS_TAB_TITLES,
} from "../../constants/constants";
import { type DocumentListItem, type DocumentsTab } from "../../types/types";
import { DocumentsSelectionBar } from "../documents-selection-bar/documents-selection-bar";
import { DocumentsTableRow } from "../documents-table-row/documents-table-row";
import { Icon } from "~/libs/components/components";
import {
  Checkbox,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type DocumentId = DocumentListItem["id"];

const HEAD_CLASS =
  "h-[38px] py-0 pr-0 pl-3.5 text-[11.5px] font-medium text-muted-foreground";

const getSelectAllState = (
  selectedCount: number,
  rowCount: number,
): boolean | "indeterminate" => {
  if (selectedCount === 0) {
    return false;
  }

  return selectedCount === rowCount ? true : "indeterminate";
};

type Properties = {
  tab: DocumentsTab;
  // One page of the tab's documents, the most recently edited first.
  documents: readonly DocumentListItem[];
};

// The one client component on the page: row selection is its only state,
// and it covers the rows of this page. The page keys the table by its page
// number, so another page starts with nothing selected. "Select all" clears
// the selection once every row is selected, and shows the mixed state while
// only some are. The design's "Space" column is left out: documents have no
// spaces. Its "Shared with" column (the members of the user's own document)
// is left out too: GET /documents does not list members. On "Shared with
// me" a "Shared by" column names the owner and the user's role instead.
// On Trash the sorted column is "Deleted", the order of that list.
//
// The selection bar and each row's "…" menu run the tab's archive and
// Trash actions (ADR-0011, decision 9); "Shared with me" has none, and no
// actions column. After the bar's action the selection is cleared. The
// selection only ever holds rows on screen: a row that left the list when
// router.refresh() read it again (its own menu's action, Undo elsewhere)
// leaves the selection too, and the rest stay selected; should it come
// back (Undo), it comes back unselected.
const DocumentsTable: FC<Properties> = ({ tab, documents }) => {
  const hasSharedByColumn = tab === DocumentListScope.SHARED;
  const hasActions = DOCUMENTS_TAB_ACTIONS[tab].length > 0;
  const isTrash = tab === DocumentListScope.TRASHED;
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<DocumentId>>(
    () => new Set(),
  );
  const [listedDocuments, setListedDocuments] = useState(documents);
  const allIds = useMemo(() => documents.map(({ id }) => id), [documents]);

  // A new list (router.refresh) drops the ids no longer on it, during
  // render, as React advises for state that follows a prop.
  if (listedDocuments !== documents) {
    setListedDocuments(documents);
    setCheckedIds((current) => {
      return new Set(allIds.filter((id) => current.has(id)));
    });
  }

  const selectedDocuments = useMemo(
    () => documents.filter(({ id }) => checkedIds.has(id)),
    [documents, checkedIds],
  );
  const selectedIds = useMemo(
    () => new Set(selectedDocuments.map(({ id }) => id)),
    [selectedDocuments],
  );

  const handleSelectAllChange = useCallback((): void => {
    setCheckedIds(
      selectedIds.size === allIds.length ? new Set() : new Set(allIds),
    );
  }, [allIds, selectedIds]);

  const handleSelectionClear = useCallback((): void => {
    setCheckedIds(new Set());
  }, []);

  const handleRowSelectedChange = useCallback(
    (id: DocumentId, isSelected: boolean): void => {
      setCheckedIds((current) => {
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
      {/* The status line is always in the DOM: a live region added together
          with its text is often not announced, so it exists empty and then
          changes. The selection bar exists only while a row is selected, as
          in the design; the table moving down on the first selection is
          accepted. */}
      <p role="status" className="sr-only">
        {selectedIds.size > 0 ? `${selectedIds.size} selected` : ""}
      </p>
      {selectedIds.size > 0 && (
        <DocumentsSelectionBar
          tab={tab}
          documents={selectedDocuments}
          onActionSuccess={handleSelectionClear}
        />
      )}
      <div className="overflow-hidden rounded-lg border">
        <Table aria-label={DOCUMENTS_TAB_TITLES[tab]} className="table-fixed">
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead scope="col" className={cn(HEAD_CLASS, "w-[29px]")}>
                <Checkbox
                  aria-label="Select all documents"
                  checked={getSelectAllState(selectedIds.size, allIds.length)}
                  onCheckedChange={handleSelectAllChange}
                  className="size-[15px]"
                />
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASS}>
                Name
              </TableHead>
              {hasSharedByColumn && (
                <TableHead scope="col" className={cn(HEAD_CLASS, "w-[240px]")}>
                  Shared by
                </TableHead>
              )}
              <TableHead
                scope="col"
                className={cn(HEAD_CLASS, "w-[90px] text-right")}
              >
                Versions
              </TableHead>
              <TableHead
                scope="col"
                aria-sort="descending"
                className={cn(
                  HEAD_CLASS,
                  isTrash ? "w-[200px]" : "w-[170px]",
                  "text-foreground",
                )}
              >
                <span className="flex items-center gap-[5px]">
                  {isTrash ? "Deleted" : "Last edited"}
                  <Icon
                    name="chevronDown"
                    strokeWidth={2.4}
                    className="size-3"
                  />
                </span>
              </TableHead>
              {hasActions && (
                <TableHead scope="col" className={cn(HEAD_CLASS, "w-[52px]")}>
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {documents.map((document) => (
              <DocumentsTableRow
                key={document.id}
                tab={tab}
                document={document}
                hasSharedByColumn={hasSharedByColumn}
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
