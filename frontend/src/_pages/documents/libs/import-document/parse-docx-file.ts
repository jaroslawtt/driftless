import { getDocxLosses } from "./libs/helpers/get-docx-losses.helper";
import { readZipCatalogue } from "./libs/helpers/read-zip-catalogue.helper";
import { type ImportResult } from "./libs/types/types";
import { parseImportFile } from "./parse-import-file";

type DocxImport = {
  // What the file holds that the import does not keep, as summary lines.
  losses: string[];
  result: ImportResult;
};

const UNREADABLE_MESSAGE = "This file can't be imported as a document";

// One .docx as a document (ADR-0025, decisions 5 and 14). The DOCX is a zip,
// so its catalogue is judged first (count, paths, declared sizes, ratio) and
// only then mammoth unpacks it; mammoth is loaded with import() here, so even
// the dialog's own chunk holds it only for a DOCX. Its HTML (pictures as data:
// addresses) goes through the same parser as a .html file: the DOM pass finds
// the pictures and puts their bytes in the list of ticket 05, and no outside
// address is ever read.
const parseDocxFile = async ({
  bytes,
  fileName,
}: {
  bytes: Uint8Array;
  fileName: string;
}): Promise<DocxImport> => {
  const refused = (message: string): DocxImport => ({
    losses: [],
    result: {
      message,
      reason: "invalid",
      report: {
        filesNotImported: 0,
        headingsLeveled: 0,
        htmlFragmentsDropped: 0,
        imagesNotImported: 0,
        lines: [],
        unknownBlocks: 0,
        unsupportedLinks: 0,
        webImagesAsLinks: 0,
      },
      status: "refused",
    },
  });
  const catalogue = readZipCatalogue(bytes);

  if (catalogue.status === "refused") {
    return refused(catalogue.message);
  }

  let html: string;

  try {
    const mammoth = await import("mammoth");
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

    // The browser build of mammoth reads `arrayBuffer`, its Node build only
    // `buffer` (tests): the second is added where Node's Buffer exists.
    ({ value: html } = await mammoth.convertToHtml(
      typeof Buffer === "undefined"
        ? { arrayBuffer }
        : { arrayBuffer, buffer: Buffer.from(bytes) },
    ));
  } catch {
    return refused(UNREADABLE_MESSAGE);
  }

  return {
    losses: getDocxLosses(bytes),
    result: parseImportFile({
      fileName: fileName.replace(/\.docx$/i, ".html"),
      text: html,
    }),
  };
};

export { parseDocxFile, type DocxImport };
