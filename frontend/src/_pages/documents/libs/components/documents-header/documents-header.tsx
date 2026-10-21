import { type FC } from "react";
import {
  DOCUMENTS_HEADING_ID,
  DOCUMENTS_TAB_TITLES,
} from "../../constants/constants";
import { hasDocumentsFilters } from "../../helpers/helpers";
import {
  type DocumentsQuery,
  type DocumentsTab,
  type DocumentsView,
} from "../../types/types";
import { DocumentsFilter } from "../documents-filter/documents-filter";
import { DocumentsSearchChip } from "../documents-search-chip/documents-search-chip";
import { DocumentsSortMenu } from "../documents-sort-menu/documents-sort-menu";
import { DocumentsViewSwitch } from "../documents-view-switch/documents-view-switch";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const TOOL_BUTTON_CLASS =
  "h-[34px] gap-[7px] px-3 text-[13px] font-normal text-foreground-700";

type Properties = {
  tab: DocumentsTab;
  view: DocumentsView;
  // The list's filters, order and search, from the URL.
  query: DocumentsQuery;
  // How many documents match the filters (`total` of GET /documents), and
  // how many the tab holds without them (`unfilteredTotal`).
  documentCount: number;
  unfilteredCount: number;
};

const getCountLabel = (count: number): string => {
  return `${String(count)} ${count === 1 ? "document" : "documents"}`;
};

// Both views offer Filter and the sort menu (ADR-0012, decision 8), whose
// button names the list's order ("Last edited", on Trash "Deleted", "Title
// A–Z"); the table also Columns, which does nothing yet and is marked
// unavailable. Before them, the search on screen with its reset
// (DocumentsSearchChip). Under the heading, the tab's size, "3 of 12
// documents" while a filter or the search narrows it.
const DocumentsHeader: FC<Properties> = ({
  tab,
  view,
  query,
  documentCount,
  unfilteredCount,
}) => {
  return (
    <header
      className={cn(
        "flex items-end justify-between gap-4",
        view === "table" ? "pb-5" : "pb-[22px]",
      )}
    >
      <div>
        {/* Focus comes here once an archive or Trash action took the rows
            it was called from off the list. */}
        <h1
          id={DOCUMENTS_HEADING_ID}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-[-0.02em] outline-none"
        >
          {DOCUMENTS_TAB_TITLES[tab]}
        </h1>
        {/* A live region, as role="status" would be: a filter changes
            this text in place, and a screen reader reads the new count
            ("0 of 12 documents" when nothing matches). role="status" is
            left to the table's selection count, the screen's one status
            line. */}
        <p
          aria-live="polite"
          aria-atomic="true"
          className="mt-[5px] text-[13px] text-muted-foreground"
        >
          {hasDocumentsFilters(query)
            ? `${String(documentCount)} of ${getCountLabel(unfilteredCount)}`
            : getCountLabel(unfilteredCount)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <DocumentsSearchChip tab={tab} view={view} query={query} />
        <DocumentsFilter
          tab={tab}
          view={view}
          query={query}
          className={TOOL_BUTTON_CLASS}
        />
        <DocumentsSortMenu
          tab={tab}
          view={view}
          query={query}
          className={TOOL_BUTTON_CLASS}
        />
        {view === "table" && (
          <Button
            type="button"
            variant="outline"
            aria-disabled="true"
            className={TOOL_BUTTON_CLASS}
          >
            Columns
            <Icon name="chevronDown" className="size-[13px]" />
          </Button>
        )}
        <DocumentsViewSwitch tab={tab} activeView={view} query={query} />
      </div>
    </header>
  );
};

export { DocumentsHeader };
