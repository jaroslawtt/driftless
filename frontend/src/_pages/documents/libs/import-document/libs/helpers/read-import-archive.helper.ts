import { AttachmentLimit } from "@shared/index";
import { unzipSync } from "fflate";
import { ImportLimit } from "../constants/import-limit.constant";
import {
  type CatalogueEntry,
  isSilentlySkipped,
  normalizePath,
  readZipCatalogue,
  UNREADABLE_MESSAGE,
} from "./read-zip-catalogue.helper";

const DOCUMENT_PATTERN = /\.(?:md|markdown|html?)$/i;
const IMAGE_PATTERN = /\.(?:png|jpe?g|gif|webp)$/i;
const TOO_LARGE_ENTRY_MESSAGE =
  "This archive holds a file that is too large to import";
const NO_DOCUMENTS_MESSAGE =
  "This archive has no Markdown or HTML files to import";

type ArchiveDocument = {
  // The directory of the file inside the archive, "" at the root.
  baseDirectory: string;
  fileName: string;
  path: string;
  text: string;
};

type ImportArchive =
  | {
      // Files by normalized path: pictures, and anything under assets/.
      assets: ReadonlyMap<string, Uint8Array>;
      documents: ArchiveDocument[];
      // Files that are neither a document nor a picture nor an asset.
      skipped: number;
      status: "ok";
    }
  | { message: string; status: "refused" };

type EntryKind = "asset" | "document" | "image" | "skipped";

const getKind = (path: string): EntryKind => {
  if (DOCUMENT_PATTERN.test(path)) {
    return "document";
  }

  if (IMAGE_PATTERN.test(path)) {
    return "image";
  }

  return path.split("/").slice(0, -1).includes("assets") ? "asset" : "skipped";
};

const getKindLimit = (kind: Exclude<EntryKind, "skipped">): number => {
  switch (kind) {
    case "document": {
      return ImportLimit.DOCUMENT_FILE_MAX_BYTES;
    }

    case "image": {
      return AttachmentLimit.IMAGE_MAX_BYTES;
    }

    case "asset": {
      return AttachmentLimit.FILE_MAX_BYTES;
    }

    default: {
      const exhaustive: never = kind;

      return exhaustive;
    }
  }
};

// The files of one zip (ADR-0025, decisions 14 and 15): a document for each
// .md, .markdown, .html and .htm at any depth, the pictures and assets they
// may name, and a count of the rest. Two passes of `unzipSync`: the catalogue
// judges the archive (see readZipCatalogue), the second pass unpacks only the
// chosen entries, each bounded by the size its catalogue declared. Folders
// make no spaces. `.docx` inside is not read (it is skipped).
const readImportArchive = (bytes: Uint8Array): ImportArchive => {
  const catalogue = readZipCatalogue(bytes);

  if (catalogue.status === "refused") {
    return catalogue;
  }

  const chosen = new Map<string, { entry: CatalogueEntry; kind: EntryKind }>();
  let skipped = 0;

  for (const entry of catalogue.entries) {
    if (isSilentlySkipped(entry.name)) {
      continue;
    }

    const path = normalizePath(entry.name);
    const kind = getKind(path);

    if (kind === "skipped") {
      skipped += 1;

      continue;
    }

    if (entry.originalSize > getKindLimit(kind)) {
      return { message: TOO_LARGE_ENTRY_MESSAGE, status: "refused" };
    }

    chosen.set(entry.name, { entry, kind });
  }

  if (![...chosen.values()].some(({ kind }) => kind === "document")) {
    return { message: NO_DOCUMENTS_MESSAGE, status: "refused" };
  }

  let unpacked: Record<string, Uint8Array>;

  try {
    unpacked = unzipSync(bytes, { filter: ({ name }) => chosen.has(name) });
  } catch {
    return { message: UNREADABLE_MESSAGE, status: "refused" };
  }

  const decoder = new TextDecoder("utf-8");
  const assets = new Map<string, Uint8Array>();
  const documents: ArchiveDocument[] = [];

  for (const [name, content] of Object.entries(unpacked)) {
    const path = normalizePath(name);
    const kind = chosen.get(name)?.kind;

    if (kind === "document") {
      const parts = path.split("/");

      documents.push({
        baseDirectory: parts.slice(0, -1).join("/"),
        fileName: parts[parts.length - 1] ?? path,
        path,
        text: decoder.decode(content),
      });
    } else {
      assets.set(path, content);
    }
  }

  documents.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return { assets, documents, skipped, status: "ok" };
};

export { readImportArchive, type ArchiveDocument, type ImportArchive };
