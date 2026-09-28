import { type FC } from "react";
import { Badge } from "~/libs/components/ui/ui";

// Next to the title of a document someone shared with the user, as in the
// design's document cards.
const SharedBadge: FC = () => {
  return (
    <Badge
      variant="outline"
      className="rounded-md px-[7px] text-[11px] font-normal text-foreground-600"
    >
      Shared
    </Badge>
  );
};

export { SharedBadge };
