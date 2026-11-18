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

    if (bytes + length > maxBytes) {
      break;
    }

    bytes += length;
    result += point;
  }

  return result;
};

type Properties = {
  maxBytes: number;
  value: string;
  // Characters to turn into "_" besides the separators (a file name of an
  // export also avoids the ones Windows refuses).
  replace?: RegExp;
};

// The one cleaning of a name that is only shown or written as a file name,
// never used as a path (ADR-0022, decision 7; ADR-0025): NFC, controls and
// bidi marks out, `/` and `\` become `_`, dots and spaces at the edges out,
// at most `maxBytes` of UTF-8. `null` means the name is unusable (empty or
// malformed UTF-16).
const cleanFileName = ({
  maxBytes,
  value,
  replace,
}: Properties): null | string => {
  const separated = value
    .normalize("NFC")
    .replace(FORBIDDEN, "")
    .replace(SEPARATORS, "_");
  const cleaned = (
    replace === undefined ? separated : separated.replace(replace, "_")
  ).replace(EDGES, "");

  if (!cleaned.isWellFormed()) {
    return null;
  }

  const name = cutToBytes(cleaned, maxBytes).replace(EDGES, "");

  return name === "" ? null : name;
};

export { cleanFileName };
