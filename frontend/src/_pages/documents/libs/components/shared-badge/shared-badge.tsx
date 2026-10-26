import { type FC } from "react";

// "Shared" after the title of a document shared with the user, in a card
// row and a table row alike (ADR-0013, decision 4), so a row says whose it
// is even with the table's "Owner" column hidden. It is the design's badge,
// drawn as the editor's "Archived" badge is. It sits outside the title's
// link, whose name stays the title, and a screen reader reads it as plain
// text after it.
const SharedBadge: FC = () => {
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px] text-foreground-600">
      Shared
    </span>
  );
};

export { SharedBadge };
