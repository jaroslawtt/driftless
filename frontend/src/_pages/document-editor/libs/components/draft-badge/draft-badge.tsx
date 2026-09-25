"use client";
import { type FC } from "react";
import { useDocumentSave } from "../document-save-provider/document-save-provider";

// "Draft" next to the breadcrumb while the new document has never been
// saved; it goes once the first edit creates the document.
const DraftBadge: FC = () => {
  const { document } = useDocumentSave();

  if (document !== null) {
    return null;
  }

  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px] text-foreground-600">
      Draft
    </span>
  );
};

export { DraftBadge };
