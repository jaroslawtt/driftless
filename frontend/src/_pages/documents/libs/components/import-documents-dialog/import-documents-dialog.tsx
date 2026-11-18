"use client";
import { useRouter } from "next/navigation";
import { type FC, useId, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";
import {
  type DocumentCreateActionResult,
  documentCreateAction,
} from "~/packages/documents/documents";
import { documentsMoveAction } from "~/packages/spaces/spaces";

const IMPORT_FILES_MAX = 20;
const IMPORT_FILE_BYTES_MAX = 5 * 1024 * 1024;
const FILE_PATTERN = /\.(?:md|markdown|html?)$/i;
const ACCEPT = ".md,.markdown,.html,.htm";

const SESSION_CHANGED_MESSAGE =
  "You're signed in as another user now. Reload the page and try again.";
const UNREACHABLE_MESSAGE = "Couldn't reach the server. Try again.";

// One file's outcome, as a line of the summary. `retry` says the same file may
// be sent again with its draft id (a lost answer; nothing is known to have
// been created or not).
type Row = {
  canRetry: boolean;
  key: string;
  name: string;
  text: string;
  tone: "created" | "failed";
};

type Target = { spaceId: string; folderId: string | null };

type Properties = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  userId: string;
  // The own space or folder on screen: new documents are moved into it.
  target: null | (Target & { name: string });
};

const getFailure = (
  result: Exclude<DocumentCreateActionResult, { status: "success" }>,
): { canRetry: boolean; text: string } => {
  switch (result.status) {
    case "error":
    case "not-sent": {
      return { canRetry: true, text: UNREACHABLE_MESSAGE };
    }

    case "invalid": {
      return {
        canRetry: false,
        text: "This file can't be imported as a document",
      };
    }

    case "too-large": {
      return {
        canRetry: false,
        text: "This file is too large for one document",
      };
    }

    case "session-changed": {
      return { canRetry: false, text: SESSION_CHANGED_MESSAGE };
    }

    default: {
      const exhaustive: never = result;

      return exhaustive;
    }
  }
};

// The "Import…" dialog (ADR-0025, decisions 5, 11, 12 and 15): up to 20
// Markdown or HTML files, each a new document made one after another through
// POST /documents with a draft id of its own (a retry of a lost answer sends
// the same one, so it never makes a second document). The parser is loaded
// with import() only when a run starts, so no page imports it statically.
// While a run is out the dialog does not close and the start button is
// aria-disabled; at the end the list is read again.
const ImportDocumentsDialog: FC<Properties> = ({
  isOpen,
  onOpenChange,
  target,
  userId,
}) => {
  const id = useId();
  const router = useRouter();
  const [files, setFiles] = useState<readonly File[]>([]);
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [error, setError] = useState<null | string>(null);
  const [isRunning, setIsRunning] = useState(false);
  const draftIds = useRef(new Map<File, string>());
  const running = useRef(false);
  const created = useRef(false);

  const close = (): void => {
    if (running.current) {
      return;
    }

    onOpenChange(false);
  };

  const importFile = async (
    file: File,
    index: number,
  ): Promise<
    { type: "row"; row: Row } | { type: "session-changed"; row: Row }
  > => {
    const key = `${String(index)}:${file.name}`;
    const failed = (
      text: string,
      canRetry = false,
    ): { type: "row"; row: Row } => ({
      type: "row",
      row: { canRetry, key, name: file.name, text, tone: "failed" },
    });

    if (!FILE_PATTERN.test(file.name)) {
      return failed(
        "not created: only .md, .markdown, .html and .htm files can be imported",
      );
    }

    if (file.size > IMPORT_FILE_BYTES_MAX) {
      return failed("not created: this file is larger than 5 MiB");
    }

    let text: string;

    try {
      text = await file.text();
    } catch {
      return failed("not created: the file couldn't be read");
    }

    const { getImportReport, parseImportFile } =
      await import("../../import-document/import-document");
    const parsed = parseImportFile({ fileName: file.name, text });

    if (parsed.status === "refused") {
      return failed(`not created: ${parsed.message}`);
    }

    const draftId = draftIds.current.get(file) ?? crypto.randomUUID();

    draftIds.current.set(file, draftId);

    let result: DocumentCreateActionResult;

    try {
      result = await documentCreateAction(
        { state: parsed.state, draftId },
        userId,
      );
    } catch {
      result = { status: "error", message: UNREACHABLE_MESSAGE };
    } finally {
      parsed.document.destroy();
    }

    if (result.status !== "success") {
      const failure = getFailure(result);
      const row: Row = {
        canRetry: failure.canRetry,
        key,
        name: file.name,
        text: `not created: ${failure.text}`,
        tone: "failed",
      };

      return result.status === "session-changed"
        ? { type: "session-changed", row }
        : { type: "row", row };
    }

    created.current = true;

    // Nothing is uploaded yet (ticket 08): every picture and file the file
    // named, bytes or not, stays the text "… not imported" in the document, so
    // each is counted in the summary too.
    const withBytes = (kind: "file" | "image"): number =>
      parsed.attachments.filter(
        (item) => item.kind === kind && item.bytes !== null,
      ).length;
    const changes = [
      ...getImportReport({
        ...parsed.report,
        filesNotImported: parsed.report.filesNotImported + withBytes("file"),
        imagesNotImported: parsed.report.imagesNotImported + withBytes("image"),
      }).lines,
    ];

    if (target !== null) {
      const moved = await documentsMoveAction([result.data.id], {
        spaceId: target.spaceId,
        folderId: target.folderId,
      }).catch(() => null);

      if (moved?.status !== "success") {
        changes.push(
          `it couldn't be moved into ${target.name}, so it is in All documents`,
        );
      }
    }

    return {
      type: "row",
      row: {
        canRetry: false,
        key,
        name: file.name,
        text:
          changes.length === 0
            ? "created"
            : `created with changes: ${changes.join("; ")}`,
        tone: "created",
      },
    };
  };

  const run = async (queue: readonly File[]): Promise<void> => {
    if (running.current || queue.length === 0) {
      return;
    }

    running.current = true;
    created.current = false;
    setIsRunning(true);
    setError(null);

    const indexOf = (file: File): number => files.indexOf(file);

    setRows((previous) =>
      previous.filter((row) => !queue.some((file) => row.name === file.name)),
    );

    let stopped = false;

    for (const file of queue) {
      let row: Row;

      if (stopped) {
        row = {
          canRetry: false,
          key: `${String(indexOf(file))}:${file.name}`,
          name: file.name,
          text: `not created: ${SESSION_CHANGED_MESSAGE}`,
          tone: "failed",
        };
      } else {
        const outcome = await importFile(file, indexOf(file));

        row = outcome.row;
        stopped = outcome.type === "session-changed";
      }

      setRows((previous) => [
        ...previous.filter((item) => item.key !== row.key),
        row,
      ]);
    }

    running.current = false;
    setIsRunning(false);

    if (created.current) {
      router.refresh();
    }
  };

  const retryable = files.filter((file) =>
    rows.some((row) => row.canRetry && row.name === file.name),
  );

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) {
          close();
        }
      }}
    >
      <DialogContent
        showCloseButton={!isRunning}
        onEscapeKeyDown={(event) => {
          if (running.current) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (running.current) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Import documents</DialogTitle>
          <DialogDescription>
            {target === null
              ? "Each Markdown or HTML file becomes a new document."
              : `Each Markdown or HTML file becomes a new document in ${target.name}.`}{" "}
            Pictures and files aren&apos;t imported: their names stay in the
            text.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-files`} className="text-[13px] font-medium">
            Files (up to {IMPORT_FILES_MAX}, .md, .markdown, .html, .htm)
          </Label>
          <input
            id={`${id}-files`}
            type="file"
            multiple
            accept={ACCEPT}
            disabled={isRunning}
            className="text-[13px]"
            onChange={(event) => {
              const picked = [...(event.target.files ?? [])];

              setRows([]);
              draftIds.current = new Map();

              if (picked.length > IMPORT_FILES_MAX) {
                setFiles([]);
                setError(
                  `Choose at most ${String(IMPORT_FILES_MAX)} files at a time. Nothing was read.`,
                );
                event.target.value = "";

                return;
              }

              setError(null);
              setFiles(picked);
            }}
          />
        </div>
        <div role="alert" className="min-h-0 text-[13px] text-destructive">
          {error}
        </div>
        {rows.length > 0 && (
          <ul className="grid max-h-60 gap-1.5 overflow-y-auto text-[13px]">
            {rows.map((row) => (
              <li
                key={row.key}
                role={row.tone === "failed" ? "alert" : "status"}
                className={cn(row.tone === "failed" && "text-destructive")}
              >
                <span className="font-medium">{row.name}</span>: {row.text}
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            aria-disabled={isRunning ? "true" : undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            onClick={close}
          >
            {rows.length > 0 && !isRunning ? "Done" : "Cancel"}
          </Button>
          {retryable.length > 0 && !isRunning && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void run(retryable);
              }}
            >
              Try again
            </Button>
          )}
          <Button
            type="button"
            aria-disabled={isRunning || files.length === 0 ? "true" : undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            onClick={() => {
              void run(files);
            }}
          >
            {isRunning
              ? "Importing…"
              : files.length === 1
                ? "Import 1 file"
                : `Import ${String(files.length)} files`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export { ImportDocumentsDialog };
