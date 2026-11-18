import {
  contentToHtml,
  type DocumentContent,
  DocumentExportScope,
  type DocumentExportScopeValue,
  ExportLimit,
  contentToMarkdown,
  type DocumentExportAttachment,
  DocumentExportFormat,
  type DocumentExportFormatValue,
  type DocumentExportResult,
  getDocumentAttachmentIds,
  getExportFileName,
} from "@shared/index";
import { type DocumentExportRepository } from "./document-export.repository";
import {
  EXPORT_MIN_BUN_VERSION,
  EXPORT_REPORT_HEADING,
} from "./libs/constants/constants";
import {
  DocumentExportBusyError,
  DocumentExportInProgressError,
  DocumentExportInTrashError,
  DocumentExportUnavailableError,
} from "./libs/exceptions/exceptions";
import {
  createExportSetSource,
  createExportZipStream,
  ExportNameAllocator,
  isBunVersionSupported,
  type PlannedDocument,
} from "./libs/helpers/helpers";
import { type ExportZipEntry } from "./libs/types/types";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { type IAttachmentStorage } from "~/libs/packages/attachment-storage/attachment-storage";
import { type ConcurrencyLimiter } from "~/libs/packages/concurrency-limiter/concurrency-limiter";
import {
  RateLimitedError,
  type RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import { type DocumentService } from "~/packages/documents/document.service";
import { DocumentNotFoundError } from "~/packages/documents/documents";
import { SpaceError } from "~/packages/spaces/spaces";
import { type SpaceRepository } from "~/packages/spaces/spaces";

type Limiter = Pick<RateLimiter, "peek" | "retryAfterSeconds" | "take">;

type Constructor = {
  // The running set exports, per user and per process.
  concurrency: Pick<ConcurrencyLimiter, "canAcquire" | "tryAcquire">;
  documentService: Pick<DocumentService, "find" | "findLive">;
  // The Bun this runs on; a set export needs EXPORT_MIN_BUN_VERSION.
  bunVersion?: string;
  // Archive limits and the batch size; the tests inject small ones.
  limits?: Partial<SetLimits>;
  limiter: Limiter;
  repository: Pick<
    DocumentExportRepository,
    | "findAttachments"
    | "findContents"
    | "findOwned"
    | "findReadable"
    | "findReadableInSpace"
  >;
  // Set exports per user an hour.
  setLimiter: Limiter;
  spaceRepository: Pick<SpaceRepository, "findAccessibleOne">;
  storage: Pick<IAttachmentStorage, "read">;
};

type SetLimits = {
  batchSize: number;
  bytesMax: number;
  entriesMax: number;
};

type SetExportRequest = {
  format: DocumentExportFormatValue;
  // The ids of `scope: selection`.
  ids?: readonly string[] | undefined;
  // Only the checks: nothing is taken and nothing is read.
  isPreflight: boolean;
  scope: DocumentExportScopeValue;
  // The space of `scope: space`.
  signal?: AbortSignal | undefined;
  spaceId?: string | undefined;
  userId: string;
};

type ExportRequest = {
  documentId: string;
  format: DocumentExportFormatValue;
  // Only the checks: nothing is spent and nothing is read (ADR-0025,
  // decision 8).
  isPreflight: boolean;
  userId: string;
};

type ExportOutcome =
  | { type: "preflight" }
  | {
      body: ReadableStream<Uint8Array> | string;
      contentType: string;
      fileName: string;
      type: "file";
    };

const EXTENSIONS = {
  [DocumentExportFormat.MARKDOWN]: ".md",
  [DocumentExportFormat.HTML]: ".html",
} as const satisfies Record<DocumentExportFormatValue, string>;

const CONTENT_TYPES = {
  [DocumentExportFormat.MARKDOWN]: "text/markdown; charset=utf-8",
  [DocumentExportFormat.HTML]: "text/html; charset=utf-8",
} as const satisfies Record<DocumentExportFormatValue, string>;

// One document as a file or a zip (ADR-0025, decisions 4, 8 and 9). It reads
// the document through `DocumentService.find`, so access, Trash and the
// content of an open room that is not yet written are exactly what the
// editor's page gets.
class DocumentExportService {
  private readonly bunVersion: string;

  private readonly concurrency: Constructor["concurrency"];

  private readonly documentService: Constructor["documentService"];

  private readonly limits: SetLimits;

  private readonly limiter: Constructor["limiter"];

  private readonly repository: Constructor["repository"];

  private readonly setLimiter: Limiter;

  private readonly spaceRepository: Constructor["spaceRepository"];

  private readonly storage: Constructor["storage"];

  public constructor({
    bunVersion = Bun.version,
    concurrency,
    documentService,
    limiter,
    limits = {},
    repository,
    setLimiter,
    spaceRepository,
    storage,
  }: Constructor) {
    this.bunVersion = bunVersion;
    this.concurrency = concurrency;
    this.documentService = documentService;
    this.limiter = limiter;
    this.limits = {
      batchSize: limits.batchSize ?? ExportLimit.BATCH_SIZE,
      bytesMax: limits.bytesMax ?? ExportLimit.ZIP_BYTES_MAX,
      entriesMax: limits.entriesMax ?? ExportLimit.ZIP_ENTRIES_MAX,
    };
    this.repository = repository;
    this.setLimiter = setLimiter;
    this.spaceRepository = spaceRepository;
    this.storage = storage;

    // Once, at construction, never per request (ADR-0025, decision 6).
    if (!isBunVersionSupported(this.bunVersion, EXPORT_MIN_BUN_VERSION)) {
      console.warn(
        "Bun < 1.4.0 has no streaming backpressure: set export is disabled",
      );
    }
  }

  // Refusals, in ADR-0025's order: DocumentNotFoundError (404), then
  // DocumentExportInTrashError (409), then RateLimitedError (429); the token
  // is spent only by a real download, a preflight only looks.
  public async exportDocument({
    documentId,
    format,
    isPreflight,
    userId,
  }: ExportRequest): Promise<ExportOutcome> {
    const document = await this.documentService.find({
      id: documentId,
      userId,
    });

    if (document.trashedAt !== null) {
      throw new DocumentExportInTrashError();
    }

    const isAllowed = isPreflight
      ? this.limiter.peek(userId)
      : this.limiter.take(userId);

    if (!isAllowed) {
      throw new RateLimitedError(this.limiter.retryAfterSeconds);
    }

    if (isPreflight) {
      return { type: "preflight" };
    }

    const streams = await this.openAttachments(
      documentId,
      getDocumentAttachmentIds(document.content),
    );
    const attachments = new Map<string, DocumentExportAttachment>(
      [...streams].map(([id, { name, stream }]) => [
        id,
        { name, isAvailable: stream !== null },
      ]),
    );
    const options = { attachments };
    const result =
      format === DocumentExportFormat.MARKDOWN
        ? contentToMarkdown(document.content, options)
        : contentToHtml(document.content, options);
    const name = getExportFileName(document.title);
    const documentPath = `${name}${EXTENSIONS[format]}`;

    if (result.assets.length === 0 && result.report.length === 0) {
      await this.cancelUnused(streams, result);

      return {
        type: "file",
        body: result.text,
        contentType: CONTENT_TYPES[format],
        fileName: documentPath,
      };
    }

    const entries: ExportZipEntry[] = [
      { type: "text", path: documentPath, text: result.text },
    ];

    if (result.report.length > 0) {
      entries.push({
        type: "text",
        path: "export-report.txt",
        text: `${EXPORT_REPORT_HEADING}\n${result.report.join("\n")}\n`,
      });
    }

    for (const asset of result.assets) {
      const stream = streams.get(asset.attachmentId)?.stream;

      if (stream !== null && stream !== undefined) {
        entries.push({ type: "stream", path: asset.path, stream });
      }
    }

    await this.cancelUnused(streams, result);

    return {
      type: "file",
      body: createExportZipStream(
        { next: async () => entries.shift() ?? null },
        {
          onError: (error) => {
            // Ids and the error's kind only, never a title, a name or a
            // text.
            console.error("Document export failed", {
              documentId,
              ...toSafeLogEntry(error),
            });
          },
        },
      ),
      contentType: "application/zip",
      fileName: `${name}.zip`,
    };
  }

  // The set export (ADR-0025, decisions 6 to 9) as a zip read as the client
  // takes it. Refusals in the ADR's order: 503 `export-unavailable` first,
  // before anything is read; then 404 and 409 `document-in-trash` while the
  // plan is made; 409 `export-in-progress` / 503 `export-busy`; and 429
  // last, so a request that does not start spends no token. A preflight goes
  // through the same steps and takes and spends nothing.
  public async exportSet(request: SetExportRequest): Promise<ExportOutcome> {
    this.assertSupported();

    const plan = await this.planSet(request);

    if (request.isPreflight) {
      const refusal = this.concurrency.canAcquire(request.userId);

      this.refuseConcurrency(refusal);

      if (!this.setLimiter.peek(request.userId)) {
        throw new RateLimitedError(this.setLimiter.retryAfterSeconds);
      }

      return { type: "preflight" };
    }

    const acquisition = this.concurrency.tryAcquire(request.userId);

    if (acquisition.type === "refused") {
      this.refuseConcurrency(acquisition.reason);
    }

    // `refuseConcurrency` throws for a refusal; this narrows the type.
    if (acquisition.type !== "acquired") {
      throw new DocumentExportBusyError();
    }

    const { release } = acquisition;

    try {
      if (!this.setLimiter.take(request.userId)) {
        throw new RateLimitedError(this.setLimiter.retryAfterSeconds);
      }

      // A signal that is aborted already never fires again.
      if (request.signal?.aborted === true) {
        release();
      } else {
        request.signal?.addEventListener("abort", release, { once: true });
      }

      const source = createExportSetSource({
        ...this.limits,
        format: request.format,
        plan: plan.documents,
        loadBatch: async (ids) =>
          await this.loadBatch(ids, plan.access, request.userId),
        openAttachments: async (documentId, ids) =>
          await this.openAttachments(documentId, ids),
      });

      return {
        type: "file",
        body: createExportZipStream(source, {
          onClose: release,
          onError: (error) => {
            // The scope and the error's kind only, never an id's content.
            console.error("Set export failed", {
              scope: request.scope,
              ...toSafeLogEntry(error),
            });
          },
        }),
        contentType: "application/zip",
        fileName: plan.fileName,
      };
    } catch (error) {
      release();

      throw error;
    }
  }

  // The checks of `exportSet` and no more; used by tests that call the
  // method with `isPreflight`.
  public async preflightSet(
    request: Omit<SetExportRequest, "isPreflight">,
  ): Promise<ExportOutcome> {
    return await this.exportSet({ ...request, isPreflight: true });
  }

  // The first statement of every set method: before any read, so a Bun
  // that cannot stream tells nothing about the documents.
  private assertSupported(): void {
    if (!isBunVersionSupported(this.bunVersion, EXPORT_MIN_BUN_VERSION)) {
      throw new DocumentExportUnavailableError();
    }
  }

  private refuseConcurrency(refusal: null | "key" | "process"): void {
    if (refusal === "key") {
      throw new DocumentExportInProgressError();
    }

    if (refusal === "process") {
      throw new DocumentExportBusyError();
    }
  }

  private async loadBatch(
    ids: readonly string[],
    access: "owned" | "readable",
    userId: string,
  ): Promise<Map<string, { content: DocumentContent }>> {
    const rows = await this.repository.findContents({ access, ids, userId });

    // An open room's changes the row has not got yet win, as in the editor.
    return new Map(
      rows.map(({ content, id }) => [
        id,
        { content: this.documentService.findLive(id)?.content ?? content },
      ]),
    );
  }

  // Who and what the set holds and where each file goes, from rows read
  // with no content; the 404 and the 409 of the ADR come from here.
  private async planSet(request: SetExportRequest): Promise<{
    access: "owned" | "readable";
    documents: PlannedDocument[];
    fileName: string;
  }> {
    const extension = EXTENSIONS[request.format];
    const date = new Date().toISOString().slice(0, 10);
    const names = new ExportNameAllocator(extension);

    if (request.scope === DocumentExportScope.SELECTION) {
      const ids = request.ids ?? [];
      const rows = await this.repository.findReadable({
        ids,
        userId: request.userId,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));

      // Any id with no access is a 404 for the whole request, then any
      // document in Trash is a 409.
      if (ids.some((id) => !byId.has(id))) {
        throw new DocumentNotFoundError();
      }

      if (rows.some(({ trashedAt }) => trashedAt !== null)) {
        throw new DocumentExportInTrashError();
      }

      return {
        access: "readable",
        fileName: `driftless-selection-${date}.zip`,
        documents: ids.flatMap((id) => {
          const row = byId.get(id);

          return row === undefined ? [] : [names.place("", row)];
        }),
      };
    }

    if (request.scope === DocumentExportScope.SPACE) {
      const space = await this.spaceRepository.findAccessibleOne({
        id: request.spaceId ?? "",
        userId: request.userId,
      });

      if (space === null) {
        throw new SpaceError("not-found");
      }

      const { folders, name } = space.toDto();
      const rows = await this.repository.findReadableInSpace({
        spaceId: request.spaceId ?? "",
        userId: request.userId,
      });
      const folderDirectories = new Map(
        folders.map((folder) => [
          folder.id,
          names.directory("", folder.name, folder.id),
        ]),
      );

      return {
        access: "readable",
        fileName: `${getExportFileName(name)}.zip`,
        documents: rows.map((row) =>
          names.place(
            row.folderId === null
              ? ""
              : (folderDirectories.get(row.folderId) ?? ""),
            row,
          ),
        ),
      };
    }

    // The account: the caller's own documents in any state. Trash/ and
    // Archive/ are flat and name the state, not the place.
    names.reserve("", ["Archive", "Trash"]);

    const rows = await this.repository.findOwned(request.userId);

    return {
      access: "owned",
      fileName: `driftless-documents-${date}.zip`,
      documents: rows.map((row) => {
        if (row.trashedAt !== null) {
          return names.place("Trash/", row);
        }

        if (row.archivedAt !== null) {
          return names.place("Archive/", row);
        }

        if (row.spaceId === null || row.spaceName === null) {
          return names.place("", row);
        }

        const space = names.directory("", row.spaceName, row.spaceId);
        const folder =
          row.folderId === null || row.folderName === null
            ? space
            : names.directory(space, row.folderName, row.folderId);

        return names.place(folder, row);
      }),
    };
  }

  // The streams of the content's attachments by id; `null` for a row whose
  // file is gone from the disk, and no entry for an id with no row (the
  // serializers treat both as unavailable).
  private async openAttachments(
    documentId: string,
    ids: readonly string[],
  ): Promise<
    Map<
      string,
      { name: string; size: number; stream: null | ReadableStream<Uint8Array> }
    >
  > {
    const rows = await this.repository.findAttachments({ documentId, ids });
    const opened = await Promise.all(
      rows.map(async ({ id, name, sizeBytes, storageKey }) => {
        const stream = await this.storage.read(storageKey).catch(() => null);

        return [id, { name, size: sizeBytes, stream }] as const;
      }),
    );

    return new Map(opened);
  }

  // A stream the text never links to (a file the serializer dropped) is not
  // read: cancel it so the file is not held open.
  private async cancelUnused(
    streams: Map<
      string,
      { name: string; size: number; stream: null | ReadableStream<Uint8Array> }
    >,
    result: DocumentExportResult,
  ): Promise<void> {
    const used = new Set(result.assets.map(({ attachmentId }) => attachmentId));

    for (const [id, { stream }] of streams) {
      if (stream !== null && !used.has(id)) {
        await stream.cancel().catch(() => undefined);
      }
    }
  }
}

export {
  DocumentExportService,
  type ExportOutcome,
  type ExportRequest,
  type SetExportRequest,
};
