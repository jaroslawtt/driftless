import { type ATTACHMENT_IMAGE_TYPES } from "@shared/index";

type Dimensions = { height: number; width: number };

const u16be = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
const u16le = (bytes: Uint8Array, at: number): number =>
  (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
const u24le = (bytes: Uint8Array, at: number): number =>
  (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16);
const u32be = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] ?? 0) * 0x1_00_00_00 +
    (((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0))) >>>
  0;

const tag = (bytes: Uint8Array, at: number): string =>
  String.fromCharCode(
    bytes[at] ?? 0,
    bytes[at + 1] ?? 0,
    bytes[at + 2] ?? 0,
    bytes[at + 3] ?? 0,
  );

const readPng = (head: Uint8Array): Dimensions | null =>
  head.length >= 24 && tag(head, 12) === "IHDR"
    ? { width: u32be(head, 16), height: u32be(head, 20) }
    : null;

const readGif = (head: Uint8Array): Dimensions | null =>
  head.length >= 10
    ? { width: u16le(head, 6), height: u16le(head, 8) }
    : null;

// Start-of-frame markers: C0-CF without DHT (C4), JPG (C8) and DAC (CC).
const isFrameMarker = (marker: number): boolean =>
  marker >= 0xc0 &&
  marker <= 0xcf &&
  marker !== 0xc4 &&
  marker !== 0xc8 &&
  marker !== 0xcc;

const readJpeg = (head: Uint8Array): Dimensions | null => {
  let at = 2;

  while (at + 4 <= head.length) {
    if (head[at] !== 0xff) return null;

    const marker = head[at + 1] ?? 0;

    // Fill bytes before a marker.
    if (marker === 0xff) {
      at += 1;
      continue;
    }

    // Markers with no length: TEM, RSTn, SOI, EOI.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      at += 2;
      continue;
    }

    // Start of scan: the frame header should have come before it.
    if (marker === 0xda) return null;

    const length = u16be(head, at + 2);

    if (length < 2) return null;

    if (isFrameMarker(marker)) {
      return at + 9 <= head.length
        ? { height: u16be(head, at + 5), width: u16be(head, at + 7) }
        : null;
    }

    at += 2 + length;
  }

  return null;
};

const readWebp = (head: Uint8Array): Dimensions | null => {
  const chunk = tag(head, 12);

  if (chunk === "VP8 ") {
    return head.length >= 30 &&
      head[23] === 0x9d &&
      head[24] === 0x01 &&
      head[25] === 0x2a
      ? {
          width: u16le(head, 26) & 0x3fff,
          height: u16le(head, 28) & 0x3fff,
        }
      : null;
  }

  if (chunk === "VP8L") {
    if (head.length < 25 || head[20] !== 0x2f) return null;

    const b0 = head[21] ?? 0;
    const b1 = head[22] ?? 0;
    const b2 = head[23] ?? 0;
    const b3 = head[24] ?? 0;

    return {
      width: 1 + (b0 | ((b1 & 0x3f) << 8)),
      height: 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)),
    };
  }

  if (chunk === "VP8X") {
    return head.length >= 30
      ? { width: 1 + u24le(head, 24), height: 1 + u24le(head, 27) }
      : null;
  }

  return null;
};

// The pixel size from the file's header, without decoding the picture
// (ADR-0022, decision 7). `null` when the header does not say (truncated,
// malformed, zero size): the caller answers "invalid-image".
const readImageDimensions = (
  contentType: (typeof ATTACHMENT_IMAGE_TYPES)[number],
  head: Uint8Array,
): Dimensions | null => {
  const result = {
    "image/png": readPng,
    "image/jpeg": readJpeg,
    "image/gif": readGif,
    "image/webp": readWebp,
  }[contentType](head);

  return result !== null && result.width > 0 && result.height > 0
    ? result
    : null;
};

export { readImageDimensions, type Dimensions };
