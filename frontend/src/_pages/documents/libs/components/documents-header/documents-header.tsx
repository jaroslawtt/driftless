import { type FC } from "react";
import { DOCUMENTS_SUMMARY } from "../../constants/constants";
import { type DocumentsView } from "../../types/types";
import { DocumentsViewSwitch } from "../documents-view-switch/documents-view-switch";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const TOOL_BUTTON_CLASS =
  "h-[34px] gap-[7px] px-3 text-[13px] font-normal text-foreground-700";

type Properties = {
  view: DocumentsView;
};

// The card view offers sorting, the table view Filter and Columns; none of
// them does anything yet. The table's controls are marked unavailable.
const DocumentsHeader: FC<Properties> = ({ view }) => {
  return (
    <header
      className={cn(
        "flex items-end justify-between gap-4",
        view === "table" ? "pb-5" : "pb-[22px]",
      )}
    >
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">
          All documents
        </h1>
        <p className="mt-[5px] text-[13px] text-muted-foreground">
          {DOCUMENTS_SUMMARY.total} documents &middot;{" "}
          {DOCUMENTS_SUMMARY.editingNow} people editing right now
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
            Last edited
            <Icon name="chevronDown" className="size-[13px]" />
          </Button>
        )}
        <DocumentsViewSwitch activeView={view} />
      </div>
    </header>
  );
};

export { DocumentsHeader };
