import { type FC } from "react";
import { DOCUMENTS_SUMMARY, TABLE_DOCUMENTS } from "../../constants/constants";
import { Button } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const PAGE_BUTTON_CLASS =
  "h-[30px] rounded-md px-[11px] text-[12.5px] font-normal";

// The first of two pages, and paging does nothing yet: both buttons are
// marked unavailable. Previous keeps the design's faded look; its grey is
// the muted text token, since the design's lighter grey is too faint.
const DocumentsTablePagination: FC = () => {
  return (
    <div className="flex items-center justify-between pt-3.5">
      <p className="text-[12.5px] text-muted-foreground">
        Showing {TABLE_DOCUMENTS.length} of {DOCUMENTS_SUMMARY.total} documents
      </p>
      <div className="flex gap-1.5">
        <Button
          type="button"
          variant="outline"
          aria-disabled="true"
          className={cn(PAGE_BUTTON_CLASS, "text-muted-foreground")}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-disabled="true"
          className={cn(PAGE_BUTTON_CLASS, "text-foreground-700")}
        >
          Next
        </Button>
      </div>
    </div>
  );
};

export { DocumentsTablePagination };
