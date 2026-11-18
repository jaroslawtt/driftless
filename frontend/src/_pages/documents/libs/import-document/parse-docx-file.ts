import { unzipSync, zipSync } from "fflate";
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

// mammoth's zip reader (jszip) inflates by the real deflate stream, not by the
// size the catalogue declares, so a DOCX that declares 1 kB and inflates to
// gigabytes would be unpacked in full. fflate's `unzipSync` writes into a
// buffer of the declared size and cuts a liar's stream short, so every part is
// unpacked here under the catalogue's limits and written back stored (level 0):
// mammoth then reads stored entries only. A part that was cut is no longer valid
// XML or a picture, and the file is refused or loses that picture.
const repackBounded = (bytes: Uint8Array): Uint8Array => {
  const parts = unzipSync(bytes, { filter: ({ name }) => !name.endsWith("/") });

  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, content]) => [
        name,
        [content, { level: 0 }],
      ]),
    ),
  );
};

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
    const bounded = repackBounded(bytes);
    const arrayBuffer = bounded.buffer.slice(
      bounded.byteOffset,
      bounded.byteOffset + bounded.byteLength,
    ) as ArrayBuffer;

    // The browser build of mammoth reads `arrayBuffer`, its Node build only
    // `buffer` (tests): the second is added where Node's Buffer exists.
    ({ value: html } = await mammoth.convertToHtml(
      typeof Buffer === "undefined"
        ? { arrayBuffer }
        : { arrayBuffer, buffer: Buffer.from(bounded) },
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
