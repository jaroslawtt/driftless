import { type ImportReport } from "../types/types";

const count = (value: number, one: string, many: string): string => {
  return `${value} ${value === 1 ? one : many}`;
};

type Counts = Omit<ImportReport, "lines">;

// The report of one file (ADR-0025, decision 12): a line only for an event
// that happened, with its number.
const getImportReport = (counts: Counts): ImportReport => {
  const lines: string[] = [];

  if (counts.headingsLeveled > 0) {
    lines.push(
      `${count(counts.headingsLeveled, "heading", "headings")} became level 3`,
    );
  }

  if (counts.webImagesAsLinks > 0) {
    lines.push(
      `${count(counts.webImagesAsLinks, "web image", "web images")} ${counts.webImagesAsLinks === 1 ? "became a link" : "became links"}`,
    );
  }

  if (counts.imagesNotImported > 0) {
    lines.push(
      `${count(counts.imagesNotImported, "image", "images")} not imported`,
    );
  }

  if (counts.filesNotImported > 0) {
    lines.push(
      `${count(counts.filesNotImported, "file", "files")} not imported`,
    );
  }

  if (counts.htmlFragmentsDropped > 0) {
    lines.push(
      `${count(counts.htmlFragmentsDropped, "HTML fragment", "HTML fragments")} ${counts.htmlFragmentsDropped === 1 ? "wasn't" : "weren't"} imported`,
    );
  }

  if (counts.unsupportedLinks > 0) {
    lines.push(
      `${count(counts.unsupportedLinks, "link", "links")} with an unsupported address became text`,
    );
  }

  if (counts.unknownBlocks > 0) {
    lines.push(
      `${count(counts.unknownBlocks, "unsupported block", "unsupported blocks")} ${counts.unknownBlocks === 1 ? "became a paragraph" : "became paragraphs"}`,
    );
  }

  return { ...counts, lines };
};

export { getImportReport };
