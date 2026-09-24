import { type FC } from "react";
import { DOCUMENTS_SUMMARY, TABLE_DOCUMENTS } from "../../constants/constants";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";

const PAGE_SIZE = TABLE_DOCUMENTS.length;
const PAGE_COUNT = Math.ceil(DOCUMENTS_SUMMARY.total / PAGE_SIZE);

// The table always shows its first page, so First and Previous are truly
// disabled. Next and Last do nothing yet: they look enabled, as in the
// design, but are marked unavailable like the page's other inert controls.
const PAGE_BUTTONS = [
  { label: "First page", icon: "firstPage", isDisabled: true },
  { label: "Previous page", icon: "previousPage", isDisabled: true },
  { label: "Next page", icon: "nextPage", isDisabled: false },
  { label: "Last page", icon: "lastPage", isDisabled: false },
] as const;

// A disabled button keeps full opacity and takes the design's fill and
// faint icon instead of the shadcn fade; the faint grey is an icon on a
// disabled control, so it is exempt from the contrast minimum.
const PAGE_BUTTON_CLASS =
  "size-[30px] rounded-md text-foreground-700 disabled:bg-row-selected disabled:text-foreground-300 disabled:opacity-100";

const DocumentsTablePagination: FC = () => {
  return (
    <div className="flex items-center justify-between pt-3.5">
      <p className="text-[12.5px] text-muted-foreground">
        Showing 1&ndash;{PAGE_SIZE} of {DOCUMENTS_SUMMARY.total} documents
      </p>
      <div className="flex items-center gap-3">
        <p className="text-[12.5px] text-foreground-700">
          Page <strong className="font-medium">1</strong> of {PAGE_COUNT}
        </p>
        <div className="flex gap-1">
          {PAGE_BUTTONS.map(({ label, icon, isDisabled }) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              size="icon"
              aria-label={label}
              {...(isDisabled
                ? { disabled: true }
                : { "aria-disabled": "true" as const })}
              className={PAGE_BUTTON_CLASS}
            >
              <Icon name={icon} className="size-3.5" />
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
};

export { DocumentsTablePagination };
