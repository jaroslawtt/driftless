"use client";
import { DocumentListScope } from "@shared/index";
import { type FC, useRef, useState } from "react";
import {
  DOCUMENT_ACTION_LABELS,
  DOCUMENTS_TAB_ACTIONS,
} from "../../constants/constants";
import {
  type DocumentAction,
  type DocumentActionTarget,
  type DocumentsTab,
} from "../../types/types";
import { useDocumentActions } from "../document-actions-provider/document-actions-provider";
import { DocumentPurgeDialog } from "../document-purge-dialog/document-purge-dialog";
import { Button } from "~/libs/components/ui/ui";

const BUTTON_CLASS =
  "h-7 rounded-md px-2.5 text-xs font-normal text-foreground-700 aria-disabled:cursor-not-allowed";

// Spaces and sharing from the list have no screens yet, so these keep the
// design's look, marked unavailable. They belong to active documents only.
const INERT_ACTIONS = {
  [DocumentListScope.OWNED]: ["Move to space", "Share"],
  [DocumentListScope.SHARED]: ["Move to space", "Share"],
  [DocumentListScope.ARCHIVED]: [],
  [DocumentListScope.TRASHED]: [],
} as const satisfies Record<DocumentsTab, readonly string[]>;

type Properties = {
  tab: DocumentsTab;
  // The selected rows, in the table's order.
  documents: readonly DocumentActionTarget[];
  // The backend took an action: the rows are leaving the list.
  onActionSuccess: () => void;
};

// Shown above the table while at least one row is selected, on every tab:
// the tab's archive and Trash actions (DOCUMENTS_TAB_ACTIONS) for every
// selected row in one request (ADR-0011, decision 9). Delete forever asks
// first. While any action of the screen is pending the buttons are
// aria-disabled and ignore clicks. A refusal keeps the selection. The
// count is hidden from screen readers: the table's status line right
// before it carries the same text and announces each change.
const DocumentsSelectionBar: FC<Properties> = ({
  tab,
  documents,
  onActionSuccess,
}) => {
  const { isPending, runAction } = useDocumentActions();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const purgeButtonRef = useRef<HTMLButtonElement>(null);
  const actions: readonly DocumentAction[] = DOCUMENTS_TAB_ACTIONS[tab];

  const run = async (action: DocumentAction): Promise<void> => {
    const isDone = await runAction({
      action,
      documents,
      origins: [barRef.current],
    });

    if (isDone) {
      onActionSuccess();
    }
  };

  return (
    <div
      ref={barRef}
      role="group"
      aria-label="Selected documents"
      className="mb-3 flex h-10 items-center justify-between rounded-lg border bg-row-selected px-3.5"
    >
      <p
        aria-hidden="true"
        className="text-[12.5px] font-medium text-foreground-700"
      >
        {documents.length} selected
      </p>
      <div className="flex items-center gap-1.5">
        {INERT_ACTIONS[tab].map((label) => (
          <Button
            key={label}
            type="button"
            variant="outline"
            size="sm"
            aria-disabled="true"
            className={BUTTON_CLASS}
          >
            {label}
          </Button>
        ))}
        {actions.map((action) => (
          <Button
            key={action}
            ref={action === "purge" ? purgeButtonRef : undefined}
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={isPending ? "true" : undefined}
            className={BUTTON_CLASS}
            onClick={() => {
              if (isPending) {
                return;
              }

              if (action === "purge") {
                setIsConfirmOpen(true);

                return;
              }

              void run(action);
            }}
          >
            {DOCUMENT_ACTION_LABELS[action]}
          </Button>
        ))}
      </div>
      {actions.includes("purge") && (
        <DocumentPurgeDialog
          isOpen={isConfirmOpen}
          onOpenChange={setIsConfirmOpen}
          documents={documents}
          onConfirm={() => {
            void run("purge");
          }}
          returnFocusTo={purgeButtonRef}
        />
      )}
    </div>
  );
};

export { DocumentsSelectionBar };
