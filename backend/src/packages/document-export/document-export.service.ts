import {
  contentToHtml,
  contentToMarkdown,
  type DocumentExportAttachment,
  DocumentExportFormat,
  type DocumentExportFormatValue,
  type DocumentExportResult,
  getDocumentAttachmentIds,
  getExportFileName,
} from "@shared/index";
import { type DocumentExportRepository } from "./document-export.repository";
import { DocumentExportInTrashError } from "./libs/exceptions/exceptions";
import { createExportZipStream } from "./libs/helpers/helpers";
import { type ExportZipEntry } from "./libs/types/types";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { type IAttachmentStorage } from "~/libs/packages/attachment-storage/attachment-storage";
import {
  RateLimitedError,
  type RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import { type DocumentService } from "~/packages/documents/document.service";

type Constructor = {
  documentService: Pick<DocumentService, "find">;
  limiter: Pick<RateLimiter, "peek" | "retryAfterSeconds" | "take">;
  repository: Pick<DocumentExportRepository, "findAttachments">;
  storage: Pick<IAttachmentStorage, "read">;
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

// What the report file starts with, so a person who opens it knows why it
// exists.
const REPORT_HEADING = "These files could not be exported:";

// One document as a file or a zip (ADR-0025, decisions 4, 8 and 9). It reads
// the document through `DocumentService.find`, so access, Trash and the
// content of an open room that is not yet written are exactly what the
// editor's page gets.
class DocumentExportService {
  private readonly documentService: Constructor["documentService"];

  private readonly limiter: Constructor["limiter"];

  private readonly repository: Constructor["repository"];

  private readonly storage: Constructor["storage"];

  public constructor({
    documentService,
    limiter,
    repository,
    storage,
  }: Constructor) {
    this.documentService = documentService;
    this.limiter = limiter;
    this.repository = repository;
    this.storage = storage;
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
        text: `${REPORT_HEADING}\n${result.report.join("\n")}\n`,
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
      body: createExportZipStream(entries, (error) => {
        // Ids and the error's kind only, never a title, a name or a text.
        console.error("Document export failed", {
          documentId,
          ...toSafeLogEntry(error),
        });
      }),
      contentType: "application/zip",
      fileName: `${name}.zip`,
    };
  }

  // The streams of the content's attachments by id; `null` for a row whose
  // file is gone from the disk, and no entry for an id with no row (the
  // serializers treat both as unavailable).
  private async openAttachments(
    documentId: string,
    ids: readonly string[],
  ): Promise<
    Map<string, { name: string; stream: null | ReadableStream<Uint8Array> }>
  > {
    const rows = await this.repository.findAttachments({ documentId, ids });
    const opened = await Promise.all(
      rows.map(async ({ id, name, storageKey }) => {
        const stream = await this.storage.read(storageKey).catch(() => null);

        return [id, { name, stream }] as const;
      }),
    );

    return new Map(opened);
  }

  // A stream the text never links to (a file the serializer dropped) is not
  // read: cancel it so the file is not held open.
  private async cancelUnused(
    streams: Map<
      string,
      { name: string; stream: null | ReadableStream<Uint8Array> }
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

export { DocumentExportService, type ExportOutcome, type ExportRequest };
