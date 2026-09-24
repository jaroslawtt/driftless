import { type FC } from "react";
import { Space } from "../../enums/enums";
import { type TableDocument } from "../../types/types";
import { cn } from "~/libs/helpers/helpers";

const MARKER_CLASS = {
  [Space.PRODUCT]: "bg-primary",
  [Space.RESEARCH]: "bg-foreground-400",
  [Space.PERSONAL]: "bg-foreground-300",
} satisfies Record<TableDocument["space"], string>;

type Properties = {
  space: TableDocument["space"];
};

// A space's name after a small square in the space's own grey. The square
// only repeats the name, so it is hidden from screen readers.
const SpaceLabel: FC<Properties> = ({ space }) => {
  return (
    <span className="flex items-center gap-[7px] text-[12.5px] text-foreground-600">
      <span
        aria-hidden="true"
        className={cn("size-[7px] shrink-0 rounded-[2px]", MARKER_CLASS[space])}
      />
      {space}
    </span>
  );
};

export { SpaceLabel };
