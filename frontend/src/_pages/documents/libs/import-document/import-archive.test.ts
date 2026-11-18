import { AttachmentLimit } from "@shared/index";
import { zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ImportArchive,
  ImportLimit,
  parseImportFile,
  readImportArchive,
} from "./import-document";
import { type ParsedImport } from "./libs/types/types";

const unzipCalls = vi.hoisted(() => ({ results: [] as unknown[] }));

vi.mock("fflate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fflate")>();

  return {
    ...actual,
    unzipSync: ((...parameters: Parameters<typeof actual.unzipSync>) => {
      const result = actual.unzipSync(...parameters);

      unzipCalls.results.push(result);

      return result;
    }) as typeof actual.unzipSync,
  };
});

// A 1x1 PNG.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (character) => character.charCodeAt(0),
);

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const zip = (files: Record<string, Uint8Array | string>): Uint8Array => {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, content]) => [
        name,
        typeof content === "string" ? encode(content) : content,
      ]),
    ),
  );
};

// Rewrites the uncompressed size the central directory declares for the
// first entry: a liar's archive without a real bomb in memory.
const declareSize = (bytes: Uint8Array, size: number): Uint8Array => {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer);

  for (let index = 0; index < copy.length - 4; index += 1) {
    if (view.getUint32(index, true) === 0x02014b50) {
      view.setUint32(index + 24, size, true);

      return copy;
    }
  }

  throw new Error("no central directory");
};

// Declares the same size as packed and as unpacked for the first entry.
const declareSizes = (bytes: Uint8Array, size: number): Uint8Array => {
  const copy = declareSize(bytes, size);
  const view = new DataView(copy.buffer);

  for (let index = 0; index < copy.length - 4; index += 1) {
    if (view.getUint32(index, true) === 0x02014b50) {
      view.setUint32(index + 20, size, true);

      return copy;
    }
  }

  throw new Error("no central directory");
};

const ok = (
  archive: ImportArchive,
): Extract<ImportArchive, { status: "ok" }> => {
  if (archive.status !== "ok") {
    throw new Error(`refused: ${archive.message}`);
  }

  return archive;
};

const documents: ParsedImport[] = [];

const parseFirst = (
  archive: Extract<ImportArchive, { status: "ok" }>,
): ParsedImport => {
  const [entry] = archive.documents;
  const parsed = parseImportFile({
    assets: archive.assets,
    baseDirectory: entry?.baseDirectory ?? "",
    fileName: entry?.fileName ?? "",
    text: entry?.text ?? "",
  });

  if (parsed.status !== "ok") {
    throw new Error("refused");
  }

  documents.push(parsed);

  return parsed;
};

afterEach(() => {
  unzipCalls.results.length = 0;

  for (const document of documents.splice(0)) {
    document.document.destroy();
  }
});

describe("readImportArchive", () => {
  it("reads a document and the picture it names, with their bytes", () => {
    const archive = ok(
      readImportArchive(
        zip({ "notes.md": "# Notes\n\n![a](img/a.png)", "img/a.png": PNG }),
      ),
    );
    const parsed = parseFirst(archive);

    expect(archive.documents).toHaveLength(1);
    expect(archive.assets.get("img/a.png")).toEqual(PNG);
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0]?.bytes).toEqual(PNG);
    expect(parsed.attachments[0]?.name).toBe("a");
  });

  it("leaves a picture the archive lacks as 'Image not imported'", () => {
    const parsed = parseFirst(
      ok(readImportArchive(zip({ "notes.md": "![gone](img/gone.png)" }))),
    );

    expect(parsed.report.imagesNotImported).toBe(1);
    expect(parsed.attachments[0]?.bytes).toBeNull();
  });

  it("resolves a picture from the file's directory, never above the root", () => {
    const archive = ok(
      readImportArchive(
        zip({ "a/doc.md": "![x](../../up.png)\n", "up.png": PNG }),
      ),
    );

    expect(archive.documents[0]?.baseDirectory).toBe("a");
    expect(archive.documents[0]?.fileName).toBe("doc.md");
    expect(parseFirst(archive).report.imagesNotImported).toBe(1);
  });

  it("makes one document for each file in any folder, foo.md and foo.html included", () => {
    const archive = ok(
      readImportArchive(
        zip({
          "a/one.md": "# One",
          "b/c/two.markdown": "# Two",
          "foo.md": "# Foo md",
          "foo.html": "<h1>Foo html</h1>",
          "deep/three.htm": "<h1>Three</h1>",
        }),
      ),
    );

    expect(archive.documents.map(({ path }) => path)).toEqual([
      "a/one.md",
      "b/c/two.markdown",
      "deep/three.htm",
      "foo.html",
      "foo.md",
    ]);
  });

  it("skips directories, __MACOSX and .DS_Store silently and counts other files", () => {
    const archive = ok(
      readImportArchive(
        zip({
          "dir/": "",
          "__MACOSX/._a.md": "x",
          ".DS_Store": "x",
          "d/.DS_Store": "x",
          "a.md": "# A",
          "notes.txt": "t",
          "inner.docx": "d",
        }),
      ),
    );

    expect(archive.documents).toHaveLength(1);
    expect(archive.skipped).toBe(2);
  });

  it("imports the Driftless export: the block gets bytes from assets/", () => {
    const id = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";
    const html = `<h1>Plan</h1><div data-type="image" data-attachment-id="${id}" data-alt="pic"><img src="assets/${id}-pic.png" alt="pic"></div>`;
    const parsed = parseFirst(
      ok(
        readImportArchive(
          zip({ "Plan.html": html, [`assets/${id}-pic.png`]: PNG }),
        ),
      ),
    );

    expect(parsed.attachments[0]?.bytes).toEqual(PNG);
    expect(parsed.state).not.toContain(id);
    expect(
      JSON.stringify(parsed.document.getXmlFragment("default").toJSON()),
    ).not.toContain(id);
  });

  it("unpacks in two passes: the first one unpacks nothing", () => {
    ok(readImportArchive(zip({ "a.md": "# A", "b.md": "# B" })));

    expect(unzipCalls.results).toHaveLength(2);
    expect(unzipCalls.results[0]).toEqual({});
    expect(Object.keys(unzipCalls.results[1] as object).sort()).toEqual([
      "a.md",
      "b.md",
    ]);
  });

  it("unpacks only the chosen entries in the second pass, not the skipped ones", () => {
    const skippedBytes = new Uint8Array(2000).map((_, index) => index % 251);

    ok(
      readImportArchive(
        zip({ "a.md": "# A", "notes/other.bin": skippedBytes }),
      ),
    );

    expect(Object.keys(unzipCalls.results[1] as object)).toEqual(["a.md"]);
  });

  it("reads a symbolic link entry as a plain file holding the target's text", () => {
    const archive = ok(
      readImportArchive(
        zipSync({
          "link.md": [
            encode("../../etc/passwd"),
            { attrs: 0o120777 << 16, os: 3 },
          ],
        }),
      ),
    );

    expect(archive.documents[0]?.text).toBe("../../etc/passwd");
    expect(archive.assets.size).toBe(0);
  });
});

describe("readImportArchive refusals", () => {
  it.each([
    ["..", "../evil.md"],
    ["inner ..", "a/../evil.md"],
    ["absolute", "/abs.md"],
    ["drive", "C:/x.md"],
    ["backslash", "a\\b.md"],
    ["NUL", "a\0b.md"],
  ])("rejects the whole archive for an unsafe path (%s)", (_name, path) => {
    const archive = readImportArchive(zip({ "good.md": "# G", [path]: "# E" }));

    expect(archive).toEqual({
      message: "This archive has an unsafe path",
      status: "refused",
    });
    // Judged from the catalogue: nothing was unpacked.
    expect(unzipCalls.results).toHaveLength(1);
  });

  it("refuses 501 entries before unpacking anything", () => {
    const files = Object.fromEntries(
      Array.from(
        { length: ImportLimit.ARCHIVE_ENTRIES_MAX + 1 },
        (_, index) => [`f${String(index)}.md`, "x"],
      ),
    );

    expect(readImportArchive(zip(files)).status).toBe("refused");
    expect(unzipCalls.results).toHaveLength(1);
  });

  it("refuses a bomb by ratio from the catalogue, unpacking nothing", () => {
    const archive = readImportArchive(
      zip({ "zeros.md": new Uint8Array(400_000) }),
    );

    expect(archive.status).toBe("refused");
    expect(unzipCalls.results).toHaveLength(1);
    expect(unzipCalls.results[0]).toEqual({});
  });

  it("refuses a declared size over 250 MiB without unpacking", () => {
    const bytes = declareSize(
      zip({ "a.md": "# A" }),
      ImportLimit.ARCHIVE_UNPACKED_MAX_BYTES + 1,
    );

    expect(readImportArchive(bytes).status).toBe("refused");
    expect(unzipCalls.results).toHaveLength(1);
  });

  it("refuses a document over 5 MiB by its declared size", () => {
    const noise = new Uint8Array(100_000).map((_, index) => (index * 7) % 251);
    const bytes = declareSize(
      zip({ "a.md": noise }),
      ImportLimit.DOCUMENT_FILE_MAX_BYTES + 1,
    );

    expect(readImportArchive(bytes).status).toBe("refused");
    expect(unzipCalls.results).toHaveLength(1);
  });

  it("refuses a picture over its own limit, though the rest of the archive is within limits", () => {
    // Stored (level 0): the ratio is 1, so only the per-kind limit refuses.
    const bytes = zipSync({
      "a.md": encode("# A"),
      "big.png": [
        new Uint8Array(AttachmentLimit.IMAGE_MAX_BYTES + 1),
        { level: 0 },
      ],
    });

    expect(readImportArchive(bytes)).toEqual({
      message: "This archive holds a file that is too large to import",
      status: "refused",
    });
    expect(unzipCalls.results).toHaveLength(1);
  });

  it("refuses an unpacked total over 250 MiB even when the ratio is 1", () => {
    // Both sizes declared past the limit: the ratio is fine, the total is not.
    const bytes = declareSizes(
      zip({ "a.md": "# A" }),
      ImportLimit.ARCHIVE_UNPACKED_MAX_BYTES + 1,
    );

    expect(readImportArchive(bytes)).toEqual({
      message: "This archive is too large when unpacked",
      status: "refused",
    });
    expect(unzipCalls.results).toHaveLength(1);
  });

  it("bounds a liar's entry by the size it declares", () => {
    const bytes = declareSize(zip({ "a.md": "x".repeat(5000) }), 100);
    const archive = readImportArchive(bytes);

    if (archive.status === "ok") {
      expect(archive.documents[0]?.text.length).toBeLessThanOrEqual(100);
    } else {
      expect(archive.message).toBe("This archive can't be read");
    }
  });

  it("refuses bytes that are no zip", () => {
    expect(readImportArchive(encode("not a zip at all"))).toEqual({
      message: "This archive can't be read",
      status: "refused",
    });
  });

  it("refuses an archive with no document", () => {
    expect(readImportArchive(zip({ "a.png": PNG })).status).toBe("refused");
  });
});
