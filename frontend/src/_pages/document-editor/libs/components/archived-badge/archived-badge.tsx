"use client";
import { type FC } from "react";
import { useDocumentSave } from "../document-save-provider/document-save-provider";

// "Archived" next to the breadcrumb on a document its owner archived
// (ADR-0011, decision 9): it is gone from the lists, but opens and is
// edited as usual. A member sees it too, the archive being the owner's.
const ArchivedBadge: FC = () => {
  const { isArchived } = useDocumentSave();

  if (!isArchived) {
    return null;
  }

  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px] text-foreground-600">
      Archived
    </span>
  );
};

export { ArchivedBadge };
