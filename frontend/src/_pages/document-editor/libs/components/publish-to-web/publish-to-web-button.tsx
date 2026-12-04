"use client";
import { DocumentAccess, type DocumentPublicationDto } from "@shared/index";
import { type FC, useRef, useState } from "react";
import { readDocumentPublication } from "../../helpers/helpers";
import { type RunOneChange, useOneChangeAtATime } from "../../hooks/hooks";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { useDocumentPublication } from "./document-publication-provider";
import { PublishToWebSection } from "./publish-to-web-section";
import { Icon } from "~/libs/components/components";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type PopoverProperties = {
  documentId: string;
  // `null`: not published.
  publication: DocumentPublicationDto | null;
};

// The globe and its popover. The one change at a time lives here, outside
// the content Radix unmounts on close: a change still in flight when the
// popover closes keeps its "Saving…", its answer lands in the page's
// publication, and a refusal that came back while it was closed shows on
// the next opening.
const PublishToWebPopover: FC<PopoverProperties> = ({
  documentId,
  publication,
}) => {
  const { setState } = useDocumentPublication();
  const [isOpen, setIsOpen] = useState(false);
  const { isSaving, error, notice, run, announce, clearError, inFlight } =
    useOneChangeAtATime();
  // Counts up with every change and every read: a read's answer is dropped
  // once anything started after it, so it never undoes a change's answer.
  const sequence = useRef(0);
  const isPublished = publication !== null;
  const label = isPublished ? "Published to the web" : "Publish to web";

  const runChange: RunOneChange = (operation) => {
    if (inFlight.current === null) {
      sequence.current += 1;
    }

    run(operation);
  };

  const onChange = (next: DocumentPublicationDto | null): void => {
    setState({ status: "ready", publication: next });
  };

  // Read again on every opening, as the Share dialog did: the document may
  // have changed since the page was drawn, and "Update published version"
  // depends on it. What the page knew stays on screen until the answer; a
  // 404 means publishing was turned off, and the button goes; any other
  // failure keeps what the page knew.
  const refresh = async (): Promise<void> => {
    if (inFlight.current !== null) {
      return;
    }

    sequence.current += 1;

    const started = sequence.current;

    try {
      const result = await readDocumentPublication(documentId);

      if (started !== sequence.current) {
        return;
      }

      if (result.status === "ready") {
        setState(result);
      } else if (result.status === "off") {
        setState({ status: "unavailable" });
      }
    } catch {
      // Keeps what the page knew.
    }
  };

  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);

        if (next) {
          void refresh();
        } else if (inFlight.current === null) {
          // The user has seen the refusal; one that comes back after the
          // popover closed waits for the next opening.
          clearError();
        }
      }}
    >
      <TooltipProvider delayDuration={300}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={label}
                data-published={isPublished}
                className="relative size-[30px] text-foreground-600"
              >
                <Icon
                  name="globe"
                  className={cn("size-[15px]", isPublished && "text-published")}
                />
                {isPublished && (
                  <span
                    aria-hidden="true"
                    data-published-dot=""
                    className="absolute top-[5px] right-[5px] size-[6px] rounded-full bg-published ring-2 ring-background"
                  />
                )}
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent
        align="end"
        aria-label="Publish to web"
        className="w-[360px] max-w-[calc(100vw-2rem)] gap-3 p-4 text-[13px]"
      >
        <PublishToWebSection
          documentId={documentId}
          publication={publication}
          isSaving={isSaving}
          run={runChange}
          announce={announce}
          onChange={onChange}
        />
        <div
          role="alert"
          className="text-[12.5px] wrap-break-word text-destructive empty:hidden"
        >
          {error !== null && <span key={error.id}>{error.text}</span>}
        </div>
        <p
          aria-live="polite"
          className="min-h-[1lh] text-[12.5px] wrap-break-word text-foreground-600"
        >
          {notice !== null && <span key={notice.id}>{notice.text}</span>}
        </p>
      </PopoverContent>
    </Popover>
  );
};

// Publish to web in the editor's top bar (ADR-0029), left of Share: a globe
// that opens a popover with the switch, the public link and "Update
// published version". Only where Share is (the owner, a stored document
// outside Trash) and only while publishing is available: the page's read
// did not answer 404 and did not fail. While the document is published the
// globe is drawn in `--published` with a dot beside it, so colour is not
// the only cue, and the button's name says so ("Published to the web").
const PublishToWebButton: FC = () => {
  const { access, document } = useDocumentSave();
  const { state } = useDocumentPublication();

  if (
    access !== DocumentAccess.OWNER ||
    document === null ||
    state.status !== "ready"
  ) {
    return null;
  }

  return (
    <PublishToWebPopover
      documentId={document.id}
      publication={state.publication}
    />
  );
};

export { PublishToWebButton };
