"use client";
import { type FC } from "react";
import { type AutosaveStatus } from "../../types/types";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { Button } from "~/libs/components/ui/ui";

const STATUS_LABEL = {
  idle: "Saved",
  pending: "Saving…",
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn't save",
  "too-large": "This document is too large to save",
  invalid: "This document can't be saved",
  conflict:
    "This document was changed in another tab. Your edits here aren't saved.",
} as const satisfies Record<AutosaveStatus, string>;

const ACTION_CLASS = "h-[26px] px-2.5 text-[12px] text-foreground-700";

// Where saving stands, in the top bar: "Saving…" from the first edit until
// the save is back, "Saved", "Couldn't save" with Retry, and, when another
// tab saved first, that message with Reload. The text is a status region,
// so a screen reader hears each change without losing its place; the
// buttons sit outside it, so they are not read out with every change. A
// new document that has not been created yet shows nothing: the Draft
// badge says it.
//
// Reload loads the page again, the other tab's text with it. Until then
// this tab's text stays in the editor, unsaved, so it can still be copied.
const SaveStatus: FC = () => {
  const { status, document, retry } = useDocumentSave();
  const label =
    status === "idle" && document === null ? "" : STATUS_LABEL[status];

  return (
    <div className="flex items-center gap-2">
      <span role="status" className="text-[12.5px] text-muted-foreground">
        {label}
      </span>
      {status === "error" && (
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          onClick={retry}
        >
          Retry
        </Button>
      )}
      {status === "conflict" && (
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload
        </Button>
      )}
    </div>
  );
};

export { SaveStatus };
