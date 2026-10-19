import { type FC } from "react";
import { Button } from "~/libs/components/ui/ui";

const ACTIONS = ["Move to space", "Share", "Archive"] as const;

type Properties = {
  selectedCount: number;
};

// Shown above the table while at least one row is selected, on every tab.
// The actions do nothing yet (spaces and sharing from the list have no
// screens; archiving, Trash and their reverse from here are ticket
// archive-and-trash/05), so they are marked unavailable while keeping the
// design's look. The count is
// hidden from screen readers: the table's status line right before it
// carries the same text and announces each change.
const DocumentsSelectionBar: FC<Properties> = ({ selectedCount }) => {
  return (
    <div className="mb-3 flex h-10 items-center justify-between rounded-lg border bg-row-selected px-3.5">
      <p
        aria-hidden="true"
        className="text-[12.5px] font-medium text-foreground-700"
      >
        {selectedCount} selected
      </p>
      <div className="flex items-center gap-1.5">
        {ACTIONS.map((action) => (
          <Button
            key={action}
            type="button"
            variant="outline"
            size="sm"
            aria-disabled="true"
            className="h-7 rounded-md px-2.5 text-xs font-normal text-foreground-700"
          >
            {action}
          </Button>
        ))}
      </div>
    </div>
  );
};

export { DocumentsSelectionBar };
