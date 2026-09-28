import { type FC } from "react";
import { DOCUMENT_ROLE_LABELS } from "../../constants/constants";
import { type DocumentListItemSharing } from "../../types/types";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  sharing: NonNullable<DocumentListItemSharing>;
  className?: string;
};

// Who shared a document with the user and what the user may do in it:
// "ada@example.com · Can edit". A long email is cut, the role never is.
// A screen reader hears one hidden text, "ada@example.com, Can edit",
// instead of the drawn pieces: the accessible name trims each piece of
// text, so a hidden ", " between them would still read
// "ada@example.com,Can edit", and without it the two run together.
const SharedByLabel: FC<Properties> = ({ sharing, className }) => {
  const role = DOCUMENT_ROLE_LABELS[sharing.role];

  return (
    <span className={cn("flex min-w-0 items-center", className)}>
      <span className="sr-only">{`${sharing.ownerEmail}, ${role}`}</span>
      <span aria-hidden="true" className="flex min-w-0 items-center gap-1">
        <span className="truncate">{sharing.ownerEmail}</span>
        <span>·</span>
        <span className="shrink-0">{role}</span>
      </span>
    </span>
  );
};

export { SharedByLabel };
