"use client";
import { type FC, useId, useRef, useState } from "react";
import { SettingsRow } from "../settings-row/settings-row";
import { ExportDocumentsDialog } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";

// The "Export all documents" row of the Data card of /settings (ADR-0025,
// decision 10):
// the user's own documents in every state, as one .zip by place (spaces and
// folders as directories, Archive/ and Trash/). A document someone else owns
// is not in it: its owner's data. The dialog chooses Markdown or HTML and
// reads a refusal (a running export, the hour's limit) out loud.
const ExportSection: FC = () => {
  const headingId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  return (
    <SettingsRow
      as="section"
      labelledBy={headingId}
      label={<h3 id={headingId}>Export all documents</h3>}
      hint="Every document you own, in any state, as one .zip in Markdown or HTML. Documents others share with you aren't included: open them one by one, or export their space."
      control={
        <Button
          ref={button}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setIsOpen(true);
          }}
        >
          Export…
        </Button>
      }
    >
      <ExportDocumentsDialog
        isOpen={isOpen}
        onOpenChange={(next) => {
          setIsOpen(next);

          if (!next) {
            requestAnimationFrame(() => button.current?.focus());
          }
        }}
        description="All the documents you own, in any state, as one .zip."
        request={{ scope: "account" }}
      />
    </SettingsRow>
  );
};

export { ExportSection };
