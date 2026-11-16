import {
  ATTACHMENT_FILE_TYPE,
  AttachmentErrorCode,
  AttachmentKind,
  AttachmentLimit,
} from "@shared/index";
import { DocumentAttachmentError } from "../../exceptions/exceptions";
import {
  type DetectedType,
  detectAttachmentType,
  SNIFF_BYTES,
} from "../detect-attachment-type/detect-attachment-type.helper";
import { readImageDimensions } from "../detect-attachment-type/read-image-dimensions.helper";

// How much of the start is kept to read a picture's header. A JPEG's frame
// header comes after its APP segments, which can be long.
const HEAD_MAX_BYTES = 1024 * 1024;

type Inspection = DetectedType & {
  height: null | number;
  width: null | number;
};

const concat = (parts: Uint8Array[], length: number): Uint8Array => {
  const result = new Uint8Array(length);
  let at = 0;

  for (const part of parts) {
    result.set(part, at);
    at += part.byteLength;
  }

  return result;
};

// A pass-through that looks at the body on its way to the disk: it finds the
// type by the first bytes, stops a picture past its own size limit without
// waiting for the end (ADR-0022, decision 8) and keeps the start for the
// header. `finish()` is for after the body has been read.
const createUploadInspector = (): {
  finish: () => Inspection;
  stream: TransformStream<Uint8Array, Uint8Array>;
} => {
  const parts: Uint8Array[] = [];
  let kept = 0;
  let total = 0;
  let detected: DetectedType | null = null;

  const head = (): Uint8Array => concat(parts, kept);
  const detect = (): void => {
    detected ??= detectAttachmentType(head());
  };

  const stream = new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk, controller) => {
      total += chunk.byteLength;

      if (kept < HEAD_MAX_BYTES) {
        const part = chunk.subarray(0, HEAD_MAX_BYTES - kept);

        parts.push(part.slice());
        kept += part.byteLength;
      }

      if (detected === null && kept >= SNIFF_BYTES) detect();

      if (
        detected?.kind === AttachmentKind.IMAGE &&
        total > AttachmentLimit.IMAGE_MAX_BYTES
      ) {
        throw new DocumentAttachmentError(AttachmentErrorCode.IMAGE_TOO_LARGE);
      }

      controller.enqueue(chunk);
    },
  });

  return {
    stream,
    finish: () => {
      detect();

      const type = detected ?? {
        contentType: ATTACHMENT_FILE_TYPE,
        kind: AttachmentKind.FILE,
      };

      if (type.kind !== AttachmentKind.IMAGE) {
        return { ...type, width: null, height: null };
      }

      const dimensions = readImageDimensions(
        type.contentType as Parameters<typeof readImageDimensions>[0],
        head(),
      );

      if (dimensions === null) {
        throw new DocumentAttachmentError(AttachmentErrorCode.INVALID_IMAGE);
      }

      if (
        dimensions.width > AttachmentLimit.IMAGE_MAX_SIDE ||
        dimensions.height > AttachmentLimit.IMAGE_MAX_SIDE ||
        dimensions.width * dimensions.height > AttachmentLimit.IMAGE_MAX_PIXELS
      ) {
        throw new DocumentAttachmentError(AttachmentErrorCode.IMAGE_DIMENSIONS);
      }

      return { ...type, ...dimensions };
    },
  };
};

export { createUploadInspector, type Inspection };
