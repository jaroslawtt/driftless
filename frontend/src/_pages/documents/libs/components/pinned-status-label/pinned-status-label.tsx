import { type FC } from "react";
import { PinnedStatus } from "../../enums/enums";
import { type PinnedDocumentStatus } from "../../types/types";
import { Badge } from "~/libs/components/ui/ui";

type Properties = {
  status: PinnedDocumentStatus;
};

// The label in the top right corner of a pinned card.
const PinnedStatusLabel: FC<Properties> = ({ status }) => {
  switch (status.kind) {
    case PinnedStatus.EDITING: {
      return (
        <span className="inline-flex shrink-0 items-center gap-[5px] text-[11.5px] text-foreground-700">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-primary"
          />
          {status.label}
        </span>
      );
    }

    case PinnedStatus.SHARED: {
      return (
        <Badge
          variant="outline"
          className="h-5 rounded-md px-[7px] text-[11px] font-normal text-foreground-600"
        >
          {status.label}
        </Badge>
      );
    }

    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
};

export { PinnedStatusLabel };
