import {
  contentToHtml,
  contentToMarkdown,
  type DocumentContent,
  type DocumentExportAttachment,
  DocumentExportFormat,
  type DocumentExportFormatValue,
  ExportLimit,
  getDocumentAttachmentIds,
} from "@shared/index";
import {
  EXPORT_NOT_INCLUDED_PREFIX,
  EXPORT_REPORT_HEADING,
} from "../../constants/constants";
import { type ExportZipEntry, type ExportZipSource } from "../../types/types";

type OpenedAttachment = {
  name: string;
  size: number;
  stream: null | ReadableStream<Uint8Array>;
};

// One document of the set: where it goes in the archive, decided before any
// content is read, so the names do not depend on the order of the reads.
type PlannedDocument = {
  // The directory with a trailing slash, or "" for the root.
  directory: string;
  fileName: string;
  id: string;
};

type Properties = {
  batchSize: number;
  entriesMax: number;
  bytesMax: number;
  format: DocumentExportFormatValue;
  // The content of these documents now, an open room's included; a document
  // that is gone or no longer readable is left out of the map.
  loadBatch: (
    ids: readonly string[],
  ) => Promise<Map<string, { content: DocumentContent }>>;
  openAttachments: (
    documentId: string,
    ids: readonly string[],
  ) => Promise<Map<string, OpenedAttachment>>;
  plan: readonly PlannedDocument[];
};

const encoder = new TextEncoder();

// What a zip entry adds beyond its data: local header, data descriptor and
// central directory record, with a generous margin for the name.
const ENTRY_OVERHEAD_BYTES = 1024;

const cancelStreams = async (
  streams: Iterable<null | ReadableStream<Uint8Array>>,
): Promise<void> => {
  for (const stream of streams) {
    await stream?.cancel().catch(() => undefined);
  }
};

// The entries of a set export, read as the client takes the archive
// (ADR-0025, decision 6): documents in batches, each document's attachments
// opened only when its turn comes. fflate writes no zip64, so the source
// keeps to `entriesMax` and `bytesMax` by whole documents: a document that
// does not fit, and every one after it, is left out and named in
// `export-report.txt`, which comes last and only when it has a line.
const createExportSetSource = ({
  batchSize,
  bytesMax,
  entriesMax,
  format,
  loadBatch,
  openAttachments,
  plan,
}: Properties): ExportZipSource => {
  const queue: ExportZipEntry[] = [];
  const reportLines: string[] = [];
  const notIncluded: string[] = [];
  let batch = new Map<string, { content: DocumentContent }>();
  let index = 0;
  let entries = 0;
  let bytes = 0;
  let isReportWritten = false;

  const pathOf = (item: PlannedDocument): string =>
    `${item.directory}${item.fileName}`;

  const nextDocument = async (): Promise<void> => {
    if (index % batchSize === 0) {
      batch = await loadBatch(
        plan.slice(index, index + batchSize).map(({ id }) => id),
      );
    }

    const item = plan[index];

    index += 1;

    const loaded = item === undefined ? undefined : batch.get(item.id);

    if (item === undefined || loaded === undefined) {
      return;
    }

    batch.delete(item.id);

    const streams = await openAttachments(
      item.id,
      getDocumentAttachmentIds(loaded.content),
    );
    const options = {
      attachments: new Map<string, DocumentExportAttachment>(
        [...streams].map(([id, { name, stream }]) => [
          id,
          { name, isAvailable: stream !== null },
        ]),
      ),
    };
    const result =
      format === DocumentExportFormat.MARKDOWN
        ? contentToMarkdown(loaded.content, options)
        : contentToHtml(loaded.content, options);
    const bundle: ExportZipEntry[] = [
      { type: "text", path: pathOf(item), text: result.text },
    ];
    let size = encoder.encode(result.text).byteLength + ENTRY_OVERHEAD_BYTES;
    const used = new Set<string>();

    for (const asset of result.assets) {
      const opened = streams.get(asset.attachmentId);

      if (opened?.stream !== null && opened?.stream !== undefined) {
        used.add(asset.attachmentId);
        bundle.push({
          type: "stream",
          path: `${item.directory}${asset.path}`,
          stream: opened.stream,
        });
        size += opened.size + ENTRY_OVERHEAD_BYTES;
      }
    }

    // A file the text never links to is not read.
    await cancelStreams(
      [...streams]
        .filter(([id]) => !used.has(id))
        .map(([, { stream }]) => stream),
    );

    // One entry stays for the report.
    if (entries + bundle.length > entriesMax - 1 || bytes + size > bytesMax) {
      await cancelStreams(
        bundle.flatMap((entry) =>
          entry.type === "stream" ? [entry.stream] : [],
        ),
      );
      notIncluded.push(
        pathOf(item),
        ...plan.slice(index).map((planned) => pathOf(planned)),
      );
      index = plan.length;

      return;
    }

    entries += bundle.length;
    bytes += size;
    reportLines.push(
      ...result.report.map((line) => `${pathOf(item)}: ${line}`),
    );
    queue.push(...bundle);
  };

  const reportEntry = (): ExportZipEntry | null => {
    const lines = [...reportLines];

    for (const path of notIncluded.slice(
      0,
      ExportLimit.REPORT_NOT_INCLUDED_MAX,
    )) {
      lines.push(`${EXPORT_NOT_INCLUDED_PREFIX}${path}`);
    }

    if (notIncluded.length > ExportLimit.REPORT_NOT_INCLUDED_MAX) {
      lines.push(
        `and ${notIncluded.length - ExportLimit.REPORT_NOT_INCLUDED_MAX} more`,
      );
    }

    return lines.length === 0
      ? null
      : {
          type: "text",
          path: "export-report.txt",
          text: `${EXPORT_REPORT_HEADING}\n${lines.join("\n")}\n`,
        };
  };

  return {
    async next() {
      while (queue.length === 0 && index < plan.length) {
        await nextDocument();
      }

      const entry = queue.shift();

      if (entry !== undefined) {
        return entry;
      }

      if (isReportWritten) {
        return null;
      }

      isReportWritten = true;

      return reportEntry();
    },
    async cancel() {
      await cancelStreams(
        queue
          .splice(0)
          .flatMap((entry) => (entry.type === "stream" ? [entry.stream] : [])),
      );
      index = plan.length;
      isReportWritten = true;
    },
  };
};

export { createExportSetSource, type OpenedAttachment, type PlannedDocument };
