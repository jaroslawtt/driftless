import { unzipSync } from "fflate";
import { ImportLimit } from "../constants/import-limit.constant";

const UNREADABLE_MESSAGE = "This archive can't be read";
const UNSAFE_PATH_MESSAGE = "This archive has an unsafe path";
const TOO_MANY_ENTRIES_MESSAGE = `This archive has more than ${String(ImportLimit.ARCHIVE_ENTRIES_MAX)} entries`;
const TOO_LARGE_MESSAGE = "This archive is too large when unpacked";

// What the zip's central directory says about one entry. `originalSize` is
// the size the entry declares: fflate never unpacks more than that, so a
// liar's entry is cut short, not made bigger.
type CatalogueEntry = {
  compression: number;
  name: string;
  originalSize: number;
  size: number;
};

type Catalogue =
  | { entries: CatalogueEntry[]; status: "ok" }
  | { message: string; status: "refused" };

const DRIVE_PATTERN = /^[A-Za-z]:/;

// ADR-0025, decision 15: `..`, an absolute path, a drive letter, a backslash
// or a NUL reject the whole archive. Symbolic links are not recognised
// (fflate hands out no attributes): such an entry is a plain file whose text
// is the link's target, and nothing is dereferenced or written to a disk.
const isUnsafePath = (name: string): boolean => {
  return (
    name.includes("\0") ||
    name.includes("\\") ||
    name.startsWith("/") ||
    DRIVE_PATTERN.test(name) ||
    name.split("/").includes("..")
  );
};

const normalizePath = (name: string): string => {
  return name
    .split("/")
    .filter((part) => part !== "" && part !== ".")
    .join("/");
};

// Directories, __MACOSX/ and .DS_Store are skipped without a word.
const isSilentlySkipped = (name: string): boolean => {
  const parts = normalizePath(name).split("/");

  return (
    name.endsWith("/") ||
    parts[0] === "__MACOSX" ||
    parts[parts.length - 1] === ".DS_Store"
  );
};

// First pass of ADR-0025, decision 15: `unzipSync` with a filter that always
// returns false unpacks nothing and hands over the catalogue. The count, the
// paths, the declared sizes and the ratio are judged from it, so a bomb is
// refused before one byte of it is unpacked. The streaming `Unzip` is not
// used (a 64 KiB chunk swelled to 67 MB, and 5 000 entries overflowed the
// stack).
const readZipCatalogue = (bytes: Uint8Array): Catalogue => {
  const entries: CatalogueEntry[] = [];

  try {
    unzipSync(bytes, {
      filter: ({ compression, name, originalSize, size }) => {
        entries.push({ compression, name, originalSize, size });

        return false;
      },
    });
  } catch {
    return { message: UNREADABLE_MESSAGE, status: "refused" };
  }

  if (entries.some(({ name }) => isUnsafePath(name))) {
    return { message: UNSAFE_PATH_MESSAGE, status: "refused" };
  }

  if (
    entries.some(({ compression }) => compression !== 0 && compression !== 8)
  ) {
    return { message: UNREADABLE_MESSAGE, status: "refused" };
  }

  if (entries.length > ImportLimit.ARCHIVE_ENTRIES_MAX) {
    return { message: TOO_MANY_ENTRIES_MESSAGE, status: "refused" };
  }

  const isOverRatio = (originalSize: number, size: number): boolean => {
    return originalSize > ImportLimit.ARCHIVE_RATIO_MAX * Math.max(size, 1);
  };
  const unpacked = entries.reduce((sum, entry) => sum + entry.originalSize, 0);
  const packed = entries.reduce((sum, entry) => sum + entry.size, 0);

  if (
    unpacked > ImportLimit.ARCHIVE_UNPACKED_MAX_BYTES ||
    isOverRatio(unpacked, packed) ||
    entries.some(
      (entry) =>
        entry.originalSize > ImportLimit.ARCHIVE_ENTRY_RATIO_FROM_BYTES &&
        isOverRatio(entry.originalSize, entry.size),
    )
  ) {
    return { message: TOO_LARGE_MESSAGE, status: "refused" };
  }

  return { entries, status: "ok" };
};

export {
  isSilentlySkipped,
  normalizePath,
  readZipCatalogue,
  UNREADABLE_MESSAGE,
  type CatalogueEntry,
};
