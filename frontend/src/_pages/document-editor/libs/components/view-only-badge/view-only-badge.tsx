"use client";
import { DocumentAccess } from "@shared/index";
import { type FC } from "react";
import { useDocumentSave } from "../document-save-provider/document-save-provider";

// "View only" in the top bar where the save state would be, for a member
// who may read the document but not change it (ADR-0008). Such a page
// saves nothing, so there is no save state to show. The text field itself
// is marked read-only for assistive technology (aria-readonly).
const ViewOnlyBadge: FC = () => {
  const { access } = useDocumentSave();

  if (access !== DocumentAccess.VIEWER) {
    return null;
  }

  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px] text-foreground-600">
      View only
    </span>
  );
};

export { ViewOnlyBadge };
