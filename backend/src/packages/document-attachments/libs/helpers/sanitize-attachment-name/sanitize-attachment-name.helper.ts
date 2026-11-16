import { AttachmentLimit } from "@shared/index";

// Controls (also NUL), the bidi overrides and isolates that reorder a name
// on screen, and the line and paragraph separators.
const FORBIDDEN = /[\p{Cc}\u202A-\u202E\u2066-\u2069\u2028\u2029]/gu;
const SEPARATORS = /[/\\]/g;
const EDGES = /^[\s.]+|[\s.]+$/gu;

const encoder = new TextEncoder();

// Cuts on a code point so the result is at most `maxBytes` of UTF-8.
const cutToBytes = (value: string, maxBytes: number): string => {
  let bytes = 0;
  let result = "";

  for (const point of value) {
    const length = encoder.encode(point).byteLength;

    if (bytes + length > maxBytes) break;

    bytes += length;
    result += point;
  }

  return result;
};

// The name an upload is stored under (ADR-0022, decision 7): the header
// value is percent-encoded UTF-8. The name is only ever shown, never used as
// a path. `null` means "invalid-name".
const sanitizeAttachmentName = (
  header: null | string | undefined,
): null | string => {
  if (header === null || header === undefined) return null;

  let decoded: string;

  try {
    decoded = decodeURIComponent(header);
  } catch {
    return null;
  }

  const cleaned = decoded
    .normalize("NFC")
    .replace(FORBIDDEN, "")
    .replace(SEPARATORS, "_")
    .replace(EDGES, "");

  if (!cleaned.isWellFormed()) return null;

  const name = cutToBytes(cleaned, AttachmentLimit.NAME_MAX_BYTES).replace(
    EDGES,
    "",
  );

  return name === "" ? null : name;
};

export { sanitizeAttachmentName };
