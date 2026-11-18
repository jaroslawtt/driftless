import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { type ExportZipSource } from "../../types/types";

type ExportZipStreamOptions = {
  onClose?: () => void;
  onError?: (error: unknown) => void;
};

const encoder = new TextEncoder();

// A zip written as a stream, one step per `pull` (ADR-0025, decision 6):
// texts are deflated, streams copied without compression. fflate writes no
// zip64, so the archive must stay under 4 GiB and 65 535 entries: a set
// source keeps to its limits (`createExportSetSource`), one document is far
// below both (200 MiB of attachments at most). A failing entry errors the
// stream: the client gets a broken download, never a complete-looking
// archive without its central directory. `onClose` runs once, when the
// stream ends, fails or is cancelled by the client.
const createExportZipStream = (
  source: ExportZipSource,
  { onClose, onError }: ExportZipStreamOptions = {},
): ReadableStream<Uint8Array> => {
  let isClosed = false;

  const close = (): void => {
    if (!isClosed) {
      isClosed = true;
      onClose?.();
    }
  };
  let zip: Zip | null = null;
  // Chunks the zip has emitted; a pull that emitted none must go on, since a
  // stream calls `pull` again only after it enqueued something.
  let emitted = 0;
  let isEnded = false;
  let current: null | {
    file: ZipPassThrough;
    reader: {
      cancel: () => Promise<void>;
      read: () => Promise<{
        done: boolean;
        value?: Uint8Array | undefined;
      }>;
    };
  } = null;

  const cancelRest = async (): Promise<void> => {
    await current?.reader.cancel().catch(() => undefined);
    current = null;
    await source.cancel?.().catch(() => undefined);
  };

  // Writes the next piece: a chunk of the open stream, a whole text, the
  // header of the next stream, or the end of the archive.
  const step = async (): Promise<void> => {
    if (zip === null) {
      isEnded = true;

      return;
    }

    if (current !== null) {
      const { done, value } = await current.reader.read();

      current.file.push(value ?? new Uint8Array(0), done);

      if (done) {
        current = null;
      }

      return;
    }

    const entry = await source.next();

    if (entry === null) {
      isEnded = true;
      zip.end();

      return;
    }

    if (entry.type === "text") {
      const file = new ZipDeflate(entry.path, { level: 6 });

      zip.add(file);
      file.push(encoder.encode(entry.text), true);

      return;
    }

    const file = new ZipPassThrough(entry.path);

    zip.add(file);
    current = { file, reader: entry.stream.getReader() };
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error !== null) {
          controller.error(error);

          return;
        }

        emitted += 1;
        controller.enqueue(chunk);

        if (final) {
          controller.close();
          close();
        }
      });
    },
    async pull(controller) {
      try {
        const before = emitted;

        while (emitted === before && !isEnded) {
          await step();
        }
      } catch (error) {
        onError?.(error);
        await cancelRest();
        zip?.terminate();
        controller.error(error);
        close();
      }
    },
    async cancel() {
      try {
        await cancelRest();
        zip?.terminate();
      } finally {
        close();
      }
    },
  });
};

export { createExportZipStream };
