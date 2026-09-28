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
const SharedByLabel: FC<Properties> = ({ sharing, className }) => {
  return (
    <span className={cn("flex min-w-0 items-center gap-1", className)}>
      <span className="truncate">{sharing.ownerEmail}</span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">{DOCUMENT_ROLE_LABELS[sharing.role]}</span>
    </span>
  );
};

export { SharedByLabel };
