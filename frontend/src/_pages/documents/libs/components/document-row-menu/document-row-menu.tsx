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
import {
  returnFocusOnClose,
  useDocumentActions,
} from "../document-actions-provider/document-actions-provider";
import { DocumentPurgeDialog } from "../document-purge-dialog/document-purge-dialog";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const DESTRUCTIVE_ACTIONS: ReadonlySet<DocumentAction> = new Set([
  "trash",
  "purge",
]);

type Properties = {
  tab: DocumentsTab;
  document: DocumentActionTarget;
  // Where the row shows the button: the rows hide it until hover or focus.
  className?: string;
};

// A row's "…" menu on the Documents screen (ADR-0011, decision 9): the
// tab's actions (DOCUMENTS_TAB_ACTIONS) for this one document; nothing on
// a tab with none. The rows draw it only for the user's own documents
// (ADR-0013, decision 5), never for one shared with the user. Move to Trash asks nothing (Undo is
// in its toast); Delete forever asks first (DocumentPurgeDialog). While
// any action of the screen is pending the button is aria-disabled and
// the menu does not open. Closing returns focus to the button only if
// nothing took it meanwhile (returnFocusOnClose): the menu closes after
// its animation, and by then a quick action may have moved focus to the
// heading, or removed the row.
const DocumentRowMenu: FC<Properties> = ({ tab, document, className }) => {
  const { isPending, runAction, openMove } = useDocumentActions();
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const actions: readonly DocumentAction[] = DOCUMENTS_TAB_ACTIONS[tab];

  if (actions.length === 0) {
    return null;
  }

  const run = (action: DocumentAction): void => {
    void runAction({
      action,
      documents: [document],
      origins: [triggerRef.current, contentRef.current],
    });
  };

  return (
    <>
      <DropdownMenu
        open={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open && !isPending);
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`More options for ${document.title}`}
            aria-disabled={isPending ? "true" : undefined}
            className={cn(
              "rounded-md text-muted-foreground aria-disabled:cursor-not-allowed data-[state=open]:opacity-100",
              className,
            )}
          >
            <Icon name="more" className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          ref={contentRef}
          align="end"
          className="w-44"
          onCloseAutoFocus={(event) => {
            returnFocusOnClose(event, triggerRef.current);
          }}
        >
          {tab === DocumentListScope.ALL && (
            <DropdownMenuItem
              onSelect={() => {
                openMove([document], [triggerRef.current, contentRef.current]);
              }}
            >
              Move to…
            </DropdownMenuItem>
          )}
          {actions.map((action) => (
            <DropdownMenuItem
              key={action}
              variant={
                DESTRUCTIVE_ACTIONS.has(action) ? "destructive" : "default"
              }
              onSelect={() => {
                if (action === "purge") {
                  setIsConfirmOpen(true);

                  return;
                }

                run(action);
              }}
            >
              {DOCUMENT_ACTION_LABELS[action]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {actions.includes("purge") && (
        <DocumentPurgeDialog
          isOpen={isConfirmOpen}
          onOpenChange={setIsConfirmOpen}
          documents={[document]}
          onConfirm={() => {
            run("purge");
          }}
          returnFocusTo={triggerRef}
        />
      )}
    </>
  );
};

export { DocumentRowMenu };
