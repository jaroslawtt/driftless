"use client";
import { type FC, useId, useRef, useState } from "react";
import { ExportDocumentsDialog } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";

// The "Export all documents" section of /settings (ADR-0025, decision 10):
// the user's own documents in every state, as one .zip by place (spaces and
// folders as directories, Archive/ and Trash/). A document someone else owns
// is not in it: its owner's data. The dialog chooses Markdown or HTML and
// reads a refusal (a running export, the hour's limit) out loud.
const ExportSection: FC = () => {
  const headingId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-[15px] font-semibold">
          Export all documents
        </h2>
        <p className="text-[13px] text-foreground-600">
          Download every document you own, in any state, as one .zip, in
          Markdown or HTML. Documents others share with you aren&apos;t
          included: open them one by one, or export their space.
        </p>
      </div>
      <Button
        ref={button}
        type="button"
        variant="outline"
        className="w-fit"
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Export all documents…
      </Button>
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
    </section>
  );
};

export { ExportSection };
