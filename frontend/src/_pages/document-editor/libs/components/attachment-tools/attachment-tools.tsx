"use client";
import { type Editor } from "@tiptap/react";
import { type FC } from "react";
import { useAttachmentUpload } from "../../hooks/use-attachment-upload.hook";
import { AttachmentNodeBar } from "./attachment-node-bar";
import { Button } from "~/libs/components/ui/ui";

type Properties = {
  editor: Editor;
  // The stored document; null on a draft nothing has created yet.
  documentId: null | string;
  // Why a file cannot be sent now (offline), null when it can.
  blockedReason: null | string;
  // The owner of the document may delete an attachment (ADR-0022,
  // decision 9).
  canDelete: boolean;
};

// Everything an editable page adds around its editor for images and files
// (ADR-0022, decision 9; ticket attachments/05): the uploader behind the
// "/" and Insert menus, the drop and the paste (useAttachmentUpload), a
// polite status region for the progress and a visible alert for a refusal
// (the document is unchanged then), and the bar over a selected image or
// file (alt text, the owner's "Delete attachment").
const AttachmentTools: FC<Properties> = ({
  editor,
  documentId,
  blockedReason,
  canDelete,
}) => {
  const { status, alert, announce, clearAlert } = useAttachmentUpload({
    editor,
    documentId,
    blockedReason,
  });

  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">
        {status}
      </div>
      <div
        role="alert"
        className="pointer-events-none fixed inset-x-0 bottom-12 z-50 flex justify-center px-4"
      >
        {alert !== null && (
          <div
            key={alert.key}
            className="pointer-events-auto flex max-w-md items-start gap-3 rounded-md border border-destructive/40 bg-background px-3 py-2 text-[13px] text-destructive shadow-md"
          >
            <span>{alert.text}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[12px] text-foreground-700"
              onClick={() => {
                clearAlert();
              }}
            >
              Dismiss
            </Button>
          </div>
        )}
      </div>
      <AttachmentNodeBar
        editor={editor}
        documentId={documentId}
        canDelete={canDelete}
        announce={announce}
      />
    </>
  );
};

export { AttachmentTools };
