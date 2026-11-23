"use client";
import { useRouter } from "next/navigation";
import { type FC, useId, useRef, useState } from "react";
import { ImportLimit } from "../../import-document/libs/constants/import-limit.constant";
import { type ImportResult } from "../../import-document/libs/types/types";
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
const TEXT_PATTERN = /\.(?:md|markdown|html?)$/i;
const DOCX_PATTERN = /\.docx$/i;
const ZIP_PATTERN = /\.zip$/i;
const ACCEPT = ".md,.markdown,.html,.htm,.docx,.zip";
const MIB = 1024 * 1024;

type FileKind = "docx" | "text" | "zip";

// The size a file may have before it is read (spec, "Limits before parsing").
const FILE_BYTES_MAX = {
  docx: ImportLimit.DOCX_MAX_BYTES,
  text: ImportLimit.DOCUMENT_FILE_MAX_BYTES,
  zip: ImportLimit.ZIP_MAX_BYTES,
} satisfies Record<FileKind, number>;
const FILE_BYTES_MAX_LABEL = {
  docx: `${String(ImportLimit.DOCX_MAX_BYTES / MIB)} MiB`,
  text: `${String(ImportLimit.DOCUMENT_FILE_MAX_BYTES / MIB)} MiB`,
  zip: `${String(ImportLimit.ZIP_MAX_BYTES / MIB)} MiB`,
} satisfies Record<FileKind, string>;
const LIMIT_MESSAGE = `up to ${String(ImportLimit.DOCUMENTS_MAX)} documents can be imported at a time`;

const getFileKind = (name: string): FileKind | null => {
  if (TEXT_PATTERN.test(name)) {
    return "text";
  }

  if (DOCX_PATTERN.test(name)) {
    return "docx";
  }

  return ZIP_PATTERN.test(name) ? "zip" : null;
};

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

// One document to make: a file, or a text file inside a zip. `load` parses it
// afresh (a retry needs a new Y.Doc, the earlier one was destroyed).
type Loaded = {
  // What a DOCX holds that is not kept (see getDocxLosses).
  losses: string[];
  result: ImportResult;
};

type Item = { key: string; load: () => Promise<Loaded>; name: string };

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
// Markdown, HTML, DOCX or zip files, each a new document made one after another through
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
  // True once a run ended: the same chosen files are not sent again, only the
  // retry repeats the ones that failed (with their draft ids).
  const [hasRun, setHasRun] = useState(false);
  // What the run is doing now while it uploads a file's pictures and files.
  const [progress, setProgress] = useState<null | string>(null);
  const draftIds = useRef(new Map<string, string>());
  const itemsRef = useRef(new Map<string, Item>());
  const running = useRef(false);
  const created = useRef(false);

  const close = (): void => {
    if (running.current) {
      return;
    }

    onOpenChange(false);
  };

  const createItem = async (
    item: Item,
  ): Promise<
    { type: "row"; row: Row } | { type: "session-changed"; row: Row }
  > => {
    const failed = (
      text: string,
      canRetry = false,
    ): { type: "row"; row: Row } => ({
      type: "row",
      row: {
        canRetry,
        key: item.key,
        name: item.name,
        text,
        tone: "failed",
      },
    });
    let loaded: Loaded;

    try {
      loaded = await item.load();
    } catch {
      return failed("not created: the file couldn't be read");
    }

    const { getImportReport } =
      await import("../../import-document/import-document");
    const { attachImportedFiles, getAttachmentLimitRefusal } =
      await import("../../import-attachments/import-attachments");
    const { losses, result: parsed } = loaded;

    if (parsed.status === "refused") {
      return failed(`not created: ${parsed.message}`);
    }

    // More pictures and files than a document takes: the file is refused
    // whole, before anything is created (ADR-0025, decision 5).
    const limitRefusal = getAttachmentLimitRefusal(parsed.attachments);

    if (limitRefusal !== null) {
      parsed.document.destroy();

      return failed(`not created: ${limitRefusal}`);
    }

    const draftId = draftIds.current.get(item.key) ?? crypto.randomUUID();

    draftIds.current.set(item.key, draftId);

    let result: DocumentCreateActionResult;

    try {
      result = await documentCreateAction(
        { state: parsed.state, draftId },
        userId,
      );
    } catch {
      result = { status: "error", message: UNREACHABLE_MESSAGE };
    }

    if (result.status !== "success") {
      parsed.document.destroy();

      const failure = getFailure(result);
      const row: Row = {
        canRetry: failure.canRetry,
        key: item.key,
        name: item.name,
        text: `not created: ${failure.text}`,
        tone: "failed",
      };

      return result.status === "session-changed"
        ? { type: "session-changed", row }
        : { type: "row", row };
    }

    created.current = true;

    // The pictures and files go to the new document one at a time and
    // replace their placeholder paragraphs through the room; whatever is not
    // uploaded or placed stays the text "… not imported" and is counted
    // here, with the reason (ADR-0025, decision 5). A 200 means an earlier
    // try already made this document from another Y.Doc: nothing is
    // uploaded, since the placeholders here are not that document's.
    const withBytes = parsed.attachments.filter(
      (entry) => entry.bytes !== null,
    );
    let attached: Awaited<ReturnType<typeof attachImportedFiles>> = {
      lines: [],
      notImported: { files: 0, images: 0 },
    };

    try {
      if (!result.created && withBytes.length > 0) {
        attached = {
          lines: [
            "pictures and files weren't uploaded: this document was already made by an earlier try",
          ],
          notImported: {
            files: withBytes.filter((entry) => entry.kind === "file").length,
            images: withBytes.filter((entry) => entry.kind === "image").length,
          },
        };
      } else {
        attached = await attachImportedFiles({
          attachments: parsed.attachments,
          document: parsed.document,
          documentId: result.data.id,
          userId,
          onProgress: (text) => {
            setProgress(`${item.name}: ${text}`);
          },
        });
      }
    } catch {
      attached = {
        lines: ["pictures and files weren't uploaded: something went wrong"],
        notImported: {
          files: withBytes.filter((entry) => entry.kind === "file").length,
          images: withBytes.filter((entry) => entry.kind === "image").length,
        },
      };
    } finally {
      parsed.document.destroy();
      setProgress(null);
    }

    const changes = [
      ...losses,
      ...getImportReport({
        ...parsed.report,
        filesNotImported:
          parsed.report.filesNotImported + attached.notImported.files,
        imagesNotImported:
          parsed.report.imagesNotImported + attached.notImported.images,
      }).lines,
      ...attached.lines,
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
        key: item.key,
        name: item.name,
        text:
          changes.length === 0
            ? "created"
            : `created with changes: ${changes.join("; ")}`,
        tone: "created",
      },
    };
  };

  // One chosen file as the documents it makes: a Markdown, HTML or DOCX file
  // is one, a zip is one for each text file inside (ADR-0025, decisions 14 and
  // 15). `used` counts the documents the run already holds, so the 100-document
  // limit covers the chosen files and the archives together.
  const expand = async (
    file: File,
    index: number,
    used: number,
  ): Promise<{ items: Item[]; rows: Row[] }> => {
    const key = `${String(index)}:${file.name}`;
    const failure = (text: string): { items: Item[]; rows: Row[] } => ({
      items: [],
      rows: [
        {
          canRetry: false,
          key,
          name: file.name,
          text: `not created: ${text}`,
          tone: "failed",
        },
      ],
    });
    const kind = getFileKind(file.name);

    if (kind === null) {
      return failure(
        "only .md, .markdown, .html, .htm, .docx and .zip files can be imported",
      );
    }

    if (file.size > FILE_BYTES_MAX[kind]) {
      return failure(`this file is larger than ${FILE_BYTES_MAX_LABEL[kind]}`);
    }

    if (used >= ImportLimit.DOCUMENTS_MAX) {
      return failure(LIMIT_MESSAGE);
    }

    const { parseDocxFile, parseImportFile, readImportArchive } =
      await import("../../import-document/import-document");

    if (kind === "text") {
      return {
        items: [
          {
            key,
            name: file.name,
            load: async () => ({
              losses: [],
              result: parseImportFile({
                fileName: file.name,
                text: await file.text(),
              }),
            }),
          },
        ],
        rows: [],
      };
    }

    let bytes: Uint8Array;

    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return failure("the file couldn't be read");
    }

    if (kind === "docx") {
      return {
        items: [
          {
            key,
            name: file.name,
            load: () => parseDocxFile({ bytes, fileName: file.name }),
          },
        ],
        rows: [],
      };
    }

    const archive = readImportArchive(bytes);

    if (archive.status === "refused") {
      return failure(archive.message);
    }

    if (used + archive.documents.length > ImportLimit.DOCUMENTS_MAX) {
      return failure(
        used === 0
          ? `This archive holds ${String(archive.documents.length)} documents; up to ${String(ImportLimit.DOCUMENTS_MAX)} can be imported at a time`
          : `This archive holds ${String(archive.documents.length)} documents, and ${String(used)} others are already chosen; up to ${String(ImportLimit.DOCUMENTS_MAX)} can be imported at a time`,
      );
    }

    const rows: Row[] = [];

    if (archive.skipped > 0) {
      rows.push({
        canRetry: false,
        key: `${key}:skipped`,
        name: file.name,
        text: `${String(archive.skipped)} ${archive.skipped === 1 ? "file" : "files"} in the archive ${archive.skipped === 1 ? "was" : "were"} skipped`,
        tone: "created",
      });
    }

    return {
      items: archive.documents.map((entry) => ({
        key: `${key}:${entry.path}`,
        name: `${file.name} › ${entry.path}`,
        load: () =>
          Promise.resolve({
            losses: [],
            result: parseImportFile({
              assets: archive.assets,
              baseDirectory: entry.baseDirectory,
              fileName: entry.fileName,
              text: entry.text,
            }),
          }),
      })),
      rows,
    };
  };

  const addRow = (row: Row): void => {
    setRows((previous) => [
      ...previous.filter((item) => item.key !== row.key),
      row,
    ]);
  };

  const start = (): boolean => {
    if (running.current) {
      return false;
    }

    running.current = true;
    created.current = false;
    setIsRunning(true);
    setError(null);

    return true;
  };

  const finish = (): void => {
    running.current = false;
    setIsRunning(false);

    if (created.current) {
      router.refresh();
    }
  };

  // Documents are made one at a time. Once the session is another user's
  // ("session-changed") the rest of the run is "not created".
  const createAll = async (queue: readonly Item[]): Promise<boolean> => {
    for (const [position, item] of queue.entries()) {
      const outcome = await createItem(item);

      addRow(outcome.row);

      if (outcome.type === "session-changed") {
        for (const rest of queue.slice(position + 1)) {
          addRow({
            canRetry: false,
            key: rest.key,
            name: rest.name,
            text: `not created: ${SESSION_CHANGED_MESSAGE}`,
            tone: "failed",
          });
        }

        return true;
      }
    }

    return false;
  };

  const run = async (queue: readonly File[]): Promise<void> => {
    if (queue.length === 0 || hasRun || !start()) {
      return;
    }

    setRows([]);
    itemsRef.current = new Map();

    let used = 0;
    let stopped = false;

    for (const file of queue) {
      const index = files.indexOf(file);

      if (stopped) {
        addRow({
          canRetry: false,
          key: `${String(index)}:${file.name}`,
          name: file.name,
          text: `not created: ${SESSION_CHANGED_MESSAGE}`,
          tone: "failed",
        });

        continue;
      }

      const { items, rows: notes } = await expand(file, index, used);

      used += items.length;

      for (const note of notes) {
        addRow(note);
      }

      for (const item of items) {
        itemsRef.current.set(item.key, item);
      }

      stopped = await createAll(items);
    }

    setHasRun(true);
    finish();
  };

  const retry = async (): Promise<void> => {
    const queue = [...itemsRef.current.values()].filter((item) =>
      rows.some((row) => row.canRetry && row.key === item.key),
    );

    if (queue.length === 0 || !start()) {
      return;
    }

    setRows((previous) =>
      previous.filter((row) => !queue.some((item) => item.key === row.key)),
    );
    await createAll(queue);
    finish();
  };

  const hasRetry = rows.some((row) => row.canRetry);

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
              ? "Each Markdown, HTML or Word file, and each text file in a zip, becomes a new document."
              : `Each Markdown, HTML or Word file, and each text file in a zip, becomes a new document in ${target.name}.`}{" "}
            Pictures and files are uploaded to the new document; any that
            can&apos;t be keep their names in the text.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-files`} className="text-[13px] font-medium">
            Files (up to {IMPORT_FILES_MAX}: .md, .markdown, .html, .htm, .docx,
            .zip)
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
              setHasRun(false);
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
        {progress !== null && (
          <p role="status" className="text-[13px] text-muted-foreground">
            {progress}
          </p>
        )}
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
          {hasRetry && !isRunning && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void retry();
              }}
            >
              Try again
            </Button>
          )}
          <Button
            type="button"
            aria-disabled={
              isRunning || hasRun || files.length === 0 ? "true" : undefined
            }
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
