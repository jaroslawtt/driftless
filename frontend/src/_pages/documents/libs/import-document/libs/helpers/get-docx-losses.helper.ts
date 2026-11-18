import { unzipSync } from "fflate";
import { ImportLimit } from "../constants/import-limit.constant";

const PART_PATTERN = /^word\/(?:document|comments|header\d*|footer\d*)\.xml$/;
const TEXT_COLOR_PATTERN = /<w:color\b[^>]*\bw:val="(?!auto"|000000")/i;

const decode = (bytes: Uint8Array | undefined): string => {
  return bytes === undefined ? "" : new TextDecoder("utf-8").decode(bytes);
};

// What a DOCX holds that the import does not keep (spec, decision 7: fonts,
// colours, headers and footers, reviewer comments, tracked changes), as the
// lines of the summary, only for what the file really has. Reads a few XML
// parts of the already-judged archive, each bounded by its declared size;
// when they cannot be read nothing is claimed.
const getDocxLosses = (bytes: Uint8Array): string[] => {
  let parts: Record<string, Uint8Array>;

  try {
    parts = unzipSync(bytes, {
      filter: ({ name, originalSize }) =>
        PART_PATTERN.test(name) &&
        originalSize <= ImportLimit.DOCX_PART_MAX_BYTES,
    });
  } catch {
    return [];
  }

  const body = decode(parts["word/document.xml"]);
  const losses: string[] = [];
  const hasFonts = /<w:rFonts\b/.test(body);
  const hasColors = TEXT_COLOR_PATTERN.test(body);

  if (hasFonts || hasColors) {
    losses.push(
      hasFonts && hasColors
        ? "fonts and text colors weren't imported"
        : hasFonts
          ? "fonts weren't imported"
          : "text colors weren't imported",
    );
  }

  const hasHeaderOrFooter = Object.entries(parts).some(
    ([name, content]) =>
      /^word\/(?:header|footer)/.test(name) && decode(content).includes("<w:t"),
  );

  if (hasHeaderOrFooter) {
    losses.push("headers and footers weren't imported");
  }

  if (decode(parts["word/comments.xml"]).includes("<w:comment ")) {
    losses.push("reviewer comments weren't imported");
  }

  if (/<w:(?:ins|del)\s/.test(body)) {
    losses.push(
      "tracked changes weren't kept (inserted text stayed, deleted text is gone)",
    );
  }

  return losses;
};

export { getDocxLosses };
