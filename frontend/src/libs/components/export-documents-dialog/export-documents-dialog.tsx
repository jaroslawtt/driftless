"use client";
import {
  DocumentExportFormat,
  type DocumentExportFormatValue,
  type DocumentExportScopeValue,
} from "@shared/index";
import { type FC, type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  RadioGroup,
  RadioGroupItem,
} from "../ui/ui";
import {
  getDocumentsExportUrl,
  startExportDownload,
} from "~/libs/helpers/helpers";

// Each format with the one line of what it does not keep (ADR-0025,
// decisions 10 and 12).
const FORMAT_OPTIONS = [
  {
    format: DocumentExportFormat.MARKDOWN,
    label: "Markdown (.md)",
    hint: "Underline, highlights, alignment and table layout aren't kept.",
  },
  {
    format: DocumentExportFormat.HTML,
    label: "HTML (.html)",
    hint: "Keeps formatting.",
  },
] as const;

const FALLBACK_MESSAGE = "The documents couldn't be exported. Try again.";

const isFormat = (value: string): value is DocumentExportFormatValue => {
  return FORMAT_OPTIONS.some((option) => option.format === value);
};

type ExportRequest = {
  // The ids of `scope: selection`.
  ids?: readonly string[];
  scope: DocumentExportScopeValue;
  // The space of `scope: space`.
  spaceId?: string;
};

type Properties = {
  // What is exported, in a sentence: "3 documents", "All of Team".
  description: ReactNode;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  request: ExportRequest;
};

type PanelProperties = Pick<Properties, "description" | "request"> & {
  onClose: () => void;
};

// The choice of a format and the download. "Download" first asks the route
// with `preflight=1` (the same refusals, nothing spent) and only then starts
// the browser's download, so a refusal (409 a running export, 429, 503) is a
// sentence here and never a bare JSON page. While the check is out the button
// is aria-disabled and ignores a second click.
const ExportPanel: FC<PanelProperties> = ({
  description,
  onClose,
  request,
}) => {
  const id = useId();
  const [format, setFormat] = useState<DocumentExportFormatValue>(
    DocumentExportFormat.MARKDOWN,
  );
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<null | string>(null);

  const start = async (): Promise<void> => {
    if (isChecking) {
      return;
    }

    setIsChecking(true);
    setError(null);

    const result = await startExportDownload({
      downloadUrl: getDocumentsExportUrl({ ...request, format }),
      fallbackMessage: FALLBACK_MESSAGE,
      preflightUrl: getDocumentsExportUrl({
        ...request,
        format,
        isPreflight: true,
      }),
    });

    setIsChecking(false);

    if (result.status === "error") {
      setError(result.message);

      return;
    }

    toast.success("Your download has started.");
    onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Export documents</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <RadioGroup
        aria-label="Format"
        value={format}
        onValueChange={(value) => {
          if (isFormat(value)) {
            setFormat(value);
          }
        }}
        className="gap-3"
      >
        {FORMAT_OPTIONS.map((option) => (
          <div key={option.format} className="flex items-start gap-2.5">
            <RadioGroupItem
              id={`${id}-${option.format}`}
              value={option.format}
              aria-describedby={`${id}-${option.format}-hint`}
              className="mt-0.5"
            />
            <div className="grid gap-0.5">
              <Label
                htmlFor={`${id}-${option.format}`}
                className="text-[13px] font-medium"
              >
                {option.label}
              </Label>
              <p
                id={`${id}-${option.format}-hint`}
                className="text-[12.5px] text-foreground-600"
              >
                {option.hint}
              </p>
            </div>
          </div>
        ))}
      </RadioGroup>
      <p className="text-[12.5px] text-foreground-600">
        You get one .zip. Pictures and files are in assets/ folders. If it would
        pass 4 GB or 65,000 files, the rest is left out and listed in
        export-report.txt.
      </p>
      <div role="alert" className="min-h-0 text-[13px] text-destructive">
        {error}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          aria-disabled={isChecking ? "true" : undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={() => {
            void start();
          }}
        >
          {isChecking ? "Checking…" : "Download"}
        </Button>
      </DialogFooter>
    </>
  );
};

// "Export…" of a set of documents (ADR-0025, decision 10): a selection, a
// space or the whole account, one zip, Markdown or HTML. Mounted by the entry
// points (the selection bar, a space's menu and header, the settings, the
// account deletion dialog); its content is mounted only while it is open, so
// every opening starts with Markdown and no old refusal.
const ExportDocumentsDialog: FC<Properties> = ({
  description,
  isOpen,
  onOpenChange,
  request,
}) => {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <ExportPanel
          description={description}
          request={request}
          onClose={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

export { ExportDocumentsDialog, type ExportRequest };
