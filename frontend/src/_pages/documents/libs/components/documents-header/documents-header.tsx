import { DocumentListScope } from "@shared/index";
import { type FC } from "react";
import {
  DOCUMENTS_HEADING_ID,
  DOCUMENTS_TAB_TITLES,
} from "../../constants/constants";
import { type DocumentsTab, type DocumentsView } from "../../types/types";
import { DocumentsViewSwitch } from "../documents-view-switch/documents-view-switch";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const TOOL_BUTTON_CLASS =
  "h-[34px] gap-[7px] px-3 text-[13px] font-normal text-foreground-700";

type Properties = {
  tab: DocumentsTab;
  view: DocumentsView;
  // How many documents the tab lists in all, from GET /documents.
  documentCount: number;
};

// The card view offers sorting, the table view Filter and Columns; none of
// them does anything yet. The table's controls are marked unavailable. The
// sort button names the list's order: "Deleted" on Trash, which lists the
// most recently deleted first, else "Last edited".
const DocumentsHeader: FC<Properties> = ({ tab, view, documentCount }) => {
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
        <p className="mt-[5px] text-[13px] text-muted-foreground">
          {`${documentCount} ${documentCount === 1 ? "document" : "documents"}`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {view === "table" ? (
          <>
            <Button
              type="button"
              variant="outline"
              aria-disabled="true"
              className={TOOL_BUTTON_CLASS}
            >
              <Icon name="filter" className="size-3.5" />
              Filter
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-disabled="true"
              className={TOOL_BUTTON_CLASS}
            >
              Columns
              <Icon name="chevronDown" className="size-[13px]" />
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" className={TOOL_BUTTON_CLASS}>
            {tab === DocumentListScope.TRASHED ? "Deleted" : "Last edited"}
            <Icon name="chevronDown" className="size-[13px]" />
          </Button>
        )}
        <DocumentsViewSwitch tab={tab} activeView={view} />
      </div>
    </header>
  );
};

export { DocumentsHeader };
