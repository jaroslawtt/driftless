import { type FC } from "react";
import { DOCUMENTS_SUMMARY } from "../../constants/constants";
import { Icon } from "../icon/icon";
import { Button, ButtonGroup } from "~/libs/components/ui/ui";

// Sorting and the view switch do nothing yet: the page shows one grid of
// pinned documents and one list of recent ones, as the design does.
const DocumentsHeader: FC = () => {
  return (
    <header className="flex items-end justify-between gap-4 pb-[22px]">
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
        <Button
          type="button"
          variant="outline"
          className="h-[34px] gap-[7px] px-3 text-[13px] font-normal text-foreground-700"
        >
          Last edited
          <Icon name="chevronDown" className="size-[13px]" />
        </Button>
        <ButtonGroup aria-label="View">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Grid view"
            aria-pressed="true"
            className="size-[34px] bg-muted text-foreground-700"
          >
            <Icon name="grid" className="size-[15px]" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="List view"
            aria-pressed="false"
            className="size-[34px] text-muted-foreground"
          >
            <Icon name="list" className="size-[15px]" />
          </Button>
        </ButtonGroup>
      </div>
    </header>
  );
};

export { DocumentsHeader };
