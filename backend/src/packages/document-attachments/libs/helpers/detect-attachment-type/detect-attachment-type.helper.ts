import {
  ATTACHMENT_FILE_TYPE,
  ATTACHMENT_IMAGE_TYPES,
  AttachmentKind,
  type AttachmentKindValue,
} from "@shared/index";

type ImageType = (typeof ATTACHMENT_IMAGE_TYPES)[number];
type DetectedType = {
  contentType: ImageType | typeof ATTACHMENT_FILE_TYPE;
  kind: AttachmentKindValue;
};

// The bytes needed to tell the four picture types apart.
const SNIFF_BYTES = 12;

const startsWith = (bytes: Uint8Array, signature: number[], at = 0): boolean =>
  bytes.length >= at + signature.length &&
  signature.every((value, index) => bytes[at + index] === value);

const ascii = (text: string): number[] =>
  [...text].map((character) => character.charCodeAt(0));

// The type by the first bytes only, never by the name or `Content-Type`
// (ADR-0022, decision 7). SVG, HTML, PDF and the rest are plain files.
const detectAttachmentType = (head: Uint8Array): DetectedType => {
  const image = (contentType: ImageType): DetectedType => ({
    contentType,
    kind: AttachmentKind.IMAGE,
  });

  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return image("image/png");
  }

  if (startsWith(head, [0xff, 0xd8, 0xff])) return image("image/jpeg");

  if (
    startsWith(head, ascii("GIF87a")) ||
    startsWith(head, ascii("GIF89a"))
  ) {
    return image("image/gif");
  }

  if (startsWith(head, ascii("RIFF")) && startsWith(head, ascii("WEBP"), 8)) {
    return image("image/webp");
  }

  return { contentType: ATTACHMENT_FILE_TYPE, kind: AttachmentKind.FILE };
};

export { detectAttachmentType, SNIFF_BYTES, type DetectedType };
