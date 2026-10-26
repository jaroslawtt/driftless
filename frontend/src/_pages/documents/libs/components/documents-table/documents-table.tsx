"use client";

import { DocumentListScope, type DocumentListSortValue } from "@shared/index";
import { useRouter } from "next/navigation";
import { type FC, useCallback, useMemo, useState } from "react";
import {
  DOCUMENTS_SORTS,
  DOCUMENTS_TAB_ACTIONS,
  DOCUMENTS_TAB_COLUMNS,
  DOCUMENTS_TAB_TITLES,
} from "../../constants/constants";
import {
  getDocumentsKeySort,
  getDocumentsPath,
  getDocumentsSort,
  getDocumentsSortPath,
} from "../../helpers/helpers";
import {
  type DocumentListItem,
  type DocumentsColumn,
  type DocumentsQuery,
  type DocumentsSortKey,
  type DocumentsTab,
} from "../../types/types";
import { useDocumentsColumns } from "../documents-columns-provider/documents-columns-provider";
import { DocumentsSelectionBar } from "../documents-selection-bar/documents-selection-bar";
import { DocumentsTableRow } from "../documents-table-row/documents-table-row";
import { Icon } from "~/libs/components/components";
import {
  Button,
  Checkbox,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";
import { type Collaborator } from "~/libs/types/types";

type DocumentId = DocumentListItem["id"];

// The columns' widths in pixels; "Name" has none and takes the rest of the
// row (the table is `table-fixed`), at least NAME_MIN_WIDTH: past that the
// table grows wider than the screen and scrolls sideways in its container
// (shadcn's `Table` wraps it in `overflow-x-auto`) instead of squeezing
// the titles or cutting the right-hand columns off. "Owner" is 240px for
// the email and the role, as the shared list's column had, plus the
// owner's 22px avatar and its 8px gap.
const COLUMN_WIDTHS = {
  selection: 29,
  owner: 270,
  versions: 90,
  created: 120,
  edited: 170,
  deleted: 200,
  actions: 52,
} as const;

const NAME_MIN_WIDTH = 160;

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

type SortableHeadProperties = {
  sortKey: DocumentsSortKey;
  label: string;
  // The list's order.
  sort: DocumentListSortValue;
  onSort: (key: DocumentsSortKey) => void;
  // In pixels; none for "Name", which takes the rest of the row.
  width?: number;
};

// A column heading that orders the list by its column (ADR-0012, decision
// 8): a button inside the `th`, so the header cell keeps its column role
// and name. Only the heading of the current order carries `aria-sort` and
// the direction's chevron (down for descending).
const SortableHead: FC<SortableHeadProperties> = ({
  sortKey,
  label,
  sort,
  onSort,
  width,
}) => {
  const { key, direction } = DOCUMENTS_SORTS[sort];
  const isSorted = key === sortKey;

  return (
    <TableHead
      scope="col"
      aria-sort={
        isSorted
          ? direction === "asc"
            ? "ascending"
            : "descending"
          : undefined
      }
      style={width === undefined ? undefined : { width }}
      className={cn(HEAD_CLASS, isSorted && "text-foreground")}
    >
      <Button
        type="button"
        variant="ghost"
        onClick={() => {
          onSort(sortKey);
        }}
        className="-ml-1.5 h-7 gap-[5px] px-1.5 text-[11.5px] font-medium text-inherit hover:bg-transparent hover:text-foreground"
      >
        {label}
        {isSorted && (
          <Icon
            name="chevronDown"
            strokeWidth={2.4}
            className={cn("size-3", direction === "asc" && "rotate-180")}
          />
        )}
      </Button>
    </TableHead>
  );
};

type Properties = {
  tab: DocumentsTab;
  // One page of the tab's documents, in the list's order.
  documents: readonly DocumentListItem[];
  // The signed-in user's avatar, for "Owner" on the user's own documents.
  owner: Collaborator;
  // The list's filters, order and search, from the URL.
  query: DocumentsQuery;
  page: number;
};

// The one client component on the page: row selection is its only state,
// and it covers the rows of this page. Another list — another page, order,
// filter or search, i.e. another URL — starts with nothing selected, even
// when a selected document is on it too; the page keeps the table mounted
// across such a change (so focus stays on a sort heading), and the table
// clears the selection itself (the ticket's «Решения»). "Select all" clears
// the selection once every row is selected, and shows the mixed state while
// only some are. The design's "Space" column is left out: documents have no
// spaces. Its "Shared with" column (the members of the user's own document)
// is left out too: GET /documents does not list members. "Owner", on "All
// documents" only, says whose each document is (ADR-0013, decision 4); the
// archive and Trash hold only the user's own. On Trash the dated column is
// "Deleted", the order of that list. "Created" (when the document was
// created) is hidden by default.
//
// Columns (ADR-0012, decision 7; DocumentsColumnsProvider) hides "Owner",
// "Versions", "Created" and "Last edited" / "Deleted", in the header
// and the rows alike; the table is `table-fixed` and "Name" has no width,
// so it takes the room a hidden column leaves. "Name", the selection and
// the actions column always show.
//
// "Name", "Created" and "Last edited" / "Deleted" order the list
// (ADR-0012, decision 8): a click on the current order's heading turns
// its direction, on another heading orders by that column in its default
// direction, A–Z or newest first (the ticket's «Решения»). It replaces the URL with the first
// page in that order, as the header's sort menu does; the table stays
// mounted, so focus stays on the heading. "Versions" and "Owner" do not
// order: the backend has no order by owner (ADR-0012, decision 3). A list ordered by a hidden column stays in that order (the
// header's sort menu names it) and no heading carries `aria-sort`.
//
// The selection bar and each row's "…" menu run the tab's archive and
// Trash actions (ADR-0011, decision 9); a tab with none would have no
// actions column. Only the user's own documents take them (ADR-0013,
// decision 5): a row shared with the user has no checkbox and no "…", and
// "Select all" selects and counts only the page's own rows, so the bar
// never holds another's document. On a page of shared rows only "Select
// all" stays in the header, disabled, and the actions column stays too:
// the header does not change between pages. After the bar's action the
// selection is cleared. The
// selection only ever holds rows on screen: a row that left the list when
// router.refresh() read it again (its own menu's action, Undo elsewhere)
// leaves the selection too, and the rest stay selected; should it come
// back (Undo), it comes back unselected.
const DocumentsTable: FC<Properties> = ({
  tab,
  documents,
  owner,
  query,
  page,
}) => {
  const router = useRouter();
  const sort = getDocumentsSort(tab, query);
  const { hiddenColumns } = useDocumentsColumns();
  const columns = useMemo(
    () =>
      DOCUMENTS_TAB_COLUMNS[tab]
        .map(({ column }): DocumentsColumn => column)
        .filter((column) => !hiddenColumns.includes(column)),
    [tab, hiddenColumns],
  );
  const hasActions = DOCUMENTS_TAB_ACTIONS[tab].length > 0;
  const isTrash = tab === DocumentListScope.TRASHED;
  const editedWidth = isTrash ? COLUMN_WIDTHS.deleted : COLUMN_WIDTHS.edited;
  const tableMinWidth = columns.reduce(
    (sum, column) => {
      return sum + (column === "edited" ? editedWidth : COLUMN_WIDTHS[column]);
    },
    COLUMN_WIDTHS.selection +
      NAME_MIN_WIDTH +
      (hasActions ? COLUMN_WIDTHS.actions : 0),
  );
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<DocumentId>>(
    () => new Set(),
  );
  const [listedDocuments, setListedDocuments] = useState(documents);
  const listPath = getDocumentsPath({ tab, view: "table", query, page });
  const [listedPath, setListedPath] = useState(listPath);
  // The rows "Select all" covers: the user's own (ADR-0013, decision 5).
  const allIds = useMemo(
    () =>
      documents.filter(({ sharing }) => sharing === null).map(({ id }) => id),
    [documents],
  );

  // During render, as React advises for state that follows a prop: another
  // URL clears the selection; the same list read again (router.refresh)
  // drops only the ids no longer on it.
  if (listedPath !== listPath) {
    setListedPath(listPath);
    setListedDocuments(documents);
    setCheckedIds(new Set());
  } else if (listedDocuments !== documents) {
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

  const handleSort = (key: DocumentsSortKey): void => {
    router.replace(
      getDocumentsSortPath({
        tab,
        view: "table",
        query,
        sort: getDocumentsKeySort(key, sort),
      }),
      { scroll: false },
    );
  };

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
        <Table
          aria-label={DOCUMENTS_TAB_TITLES[tab]}
          style={{ minWidth: tableMinWidth }}
          className="table-fixed"
        >
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead
                scope="col"
                style={{ width: COLUMN_WIDTHS.selection }}
                className={HEAD_CLASS}
              >
                <Checkbox
                  aria-label="Select all documents"
                  checked={getSelectAllState(selectedIds.size, allIds.length)}
                  disabled={allIds.length === 0}
                  onCheckedChange={handleSelectAllChange}
                  className="size-[15px]"
                />
              </TableHead>
              <SortableHead
                sortKey="title"
                label="Name"
                sort={sort}
                onSort={handleSort}
              />
              {columns.includes("owner") && (
                <TableHead
                  scope="col"
                  style={{ width: COLUMN_WIDTHS.owner }}
                  className={HEAD_CLASS}
                >
                  Owner
                </TableHead>
              )}
              {columns.includes("versions") && (
                <TableHead
                  scope="col"
                  style={{ width: COLUMN_WIDTHS.versions }}
                  className={cn(HEAD_CLASS, "text-right")}
                >
                  Versions
                </TableHead>
              )}
              {columns.includes("created") && (
                <SortableHead
                  sortKey="created"
                  label="Created"
                  sort={sort}
                  onSort={handleSort}
                  width={COLUMN_WIDTHS.created}
                />
              )}
              {columns.includes("edited") && (
                <SortableHead
                  sortKey={isTrash ? "deleted" : "edited"}
                  label={isTrash ? "Deleted" : "Last edited"}
                  sort={sort}
                  onSort={handleSort}
                  width={editedWidth}
                />
              )}
              {hasActions && (
                <TableHead
                  scope="col"
                  style={{ width: COLUMN_WIDTHS.actions }}
                  className={HEAD_CLASS}
                >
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
                owner={owner}
                columns={columns}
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
