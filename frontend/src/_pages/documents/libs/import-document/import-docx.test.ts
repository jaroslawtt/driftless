import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COLLABORATION_FRAGMENT_NAME } from "@shared/index";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseDocxFile } from "./import-document";
import {
  buildDocx,
  bold,
  encode,
  list,
  paragraph,
  picture,
  PNG,
  table,
  W,
} from "./libs/test-helpers/build-docx.helper";
import { type ParsedImport } from "./libs/types/types";

type ConvertInput = { arrayBuffer?: ArrayBuffer; buffer?: Uint8Array };
type Mammoth = {
  convertToHtml: (input: ConvertInput) => Promise<unknown>;
};

// Every input mammoth is given, to see what it is handed (not what it did).
const mammothInputs = vi.hoisted(() => ({ calls: [] as unknown[] }));

vi.mock("mammoth", async (importOriginal) => {
  const actual = await importOriginal<Mammoth & { default?: Mammoth }>();
  const wrap = (mammoth: Mammoth): Mammoth => ({
    ...mammoth,
    convertToHtml: (input) => {
      mammothInputs.calls.push(input);

      return mammoth.convertToHtml(input);
    },
  });

  return { ...wrap(actual), default: wrap(actual.default ?? actual) };
});

const documents: ParsedImport[] = [];

const parse = async (
  bytes: Uint8Array,
  fileName = "report.docx",
): Promise<{ losses: string[]; parsed: ParsedImport }> => {
  const { losses, result } = await parseDocxFile({ bytes, fileName });

  if (result.status !== "ok") {
    throw new Error(`refused: ${result.message}`);
  }

  documents.push(result);

  return { losses, parsed: result };
};

const getContent = (parsed: ParsedImport): string => {
  return JSON.stringify(
    parsed.document.getXmlFragment(COLLABORATION_FRAGMENT_NAME).toJSON(),
  );
};

afterEach(() => {
  mammothInputs.calls.length = 0;

  for (const document of documents.splice(0)) {
    document.document.destroy();
  }
});

describe("parseDocxFile", () => {
  it("turns headings, a list, a table, bold text and a picture into a document", async () => {
    const { parsed } = await parse(
      buildDocx({
        body: [
          paragraph("Quarterly report", "Heading1"),
          paragraph("Section", "Heading2"),
          paragraph("First item", "ListParagraph", list),
          paragraph("Second item", "ListParagraph", list),
          table,
          bold,
          picture,
        ].join(""),
      }),
    );
    const content = getContent(parsed);

    expect(parsed.title).toBe("Quarterly report");
    expect(content).toContain("<heading");
    expect(content).toContain("<bulletlist>");
    expect(content).toContain("First item");
    expect(content).toContain("<table>");
    expect(content).toContain("Cell B");
    expect(content).toContain("<bold>Strong</bold>");
  });

  it("puts the picture's bytes in the list and leaves 'Image not imported' in the text", async () => {
    const { parsed } = await parse(
      buildDocx({ body: paragraph("Title", "Heading1") + picture }),
    );

    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0]?.kind).toBe("image");
    expect(parsed.attachments[0]?.bytes).toEqual(PNG);
    expect(getContent(parsed)).toContain("Image not imported");
    expect(parsed.report.imagesNotImported).toBe(0);
  });

  it("says what the file holds that is lost, and only that", async () => {
    const plain = await parse(
      buildDocx({ body: paragraph("Plain", "Heading1") }),
    );

    expect(plain.losses).toEqual([]);

    const rich = await parse(
      buildDocx({
        body: String.raw`<w:p><w:r><w:rPr><w:rFonts w:ascii="Comic Sans MS"/><w:color w:val="FF0000"/></w:rPr><w:t>Red</w:t></w:r></w:p><w:ins w:id="1" w:author="a"><w:r><w:t>new</w:t></w:r></w:ins>`,
        extra: {
          "word/comments.xml": `<w:comments ${W}><w:comment w:id="0" w:author="a"><w:p><w:r><w:t>Note</w:t></w:r></w:p></w:comment></w:comments>`,
          "word/header1.xml": `<w:hdr ${W}><w:p><w:r><w:t>Header text</w:t></w:r></w:p></w:hdr>`,
        },
      }),
    );

    expect(rich.losses).toEqual([
      "fonts and text colors weren't imported",
      "headers and footers weren't imported",
      "reviewer comments weren't imported",
      "tracked changes weren't kept (inserted text stayed, deleted text is gone)",
    ]);
  });

  it("refuses bytes that are no DOCX", async () => {
    const { result } = await parseDocxFile({
      bytes: encode("not a docx"),
      fileName: "x.docx",
    });

    expect(result.status).toBe("refused");
  });
});

// Rewrites what the central directory declares for one entry: the liar's
// archive of a DOCX bomb, without the bomb in memory.
const declareEntrySize = (
  bytes: Uint8Array,
  name: string,
  size: number,
): Uint8Array => {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer);

  for (let index = 0; index < copy.length - 46; index += 1) {
    if (view.getUint32(index, true) !== 0x02014b50) {
      continue;
    }

    const nameLength = view.getUint16(index + 28, true);
    const entryName = new TextDecoder().decode(
      copy.subarray(index + 46, index + 46 + nameLength),
    );

    if (entryName === name) {
      view.setUint32(index + 24, size, true);

      return copy;
    }
  }

  throw new Error(`no entry ${name}`);
};

// ADR-0025, decisions 14 and 15: mammoth (jszip) inflates by the real stream,
// so it is handed only bytes that fflate already bounded by the declared sizes.
describe("parseDocxFile bounds what mammoth unpacks", () => {
  const getLyingDocx = (): Uint8Array => {
    const honest = buildDocx({ body: paragraph("x".repeat(3_000_000)) });

    return declareEntrySize(honest, "word/document.xml", 1000);
  };

  it("hands mammoth stored parts cut to their declared size, and refuses the cut XML", async () => {
    const { result } = await parseDocxFile({
      bytes: getLyingDocx(),
      fileName: "bomb.docx",
    });

    expect(result.status).toBe("refused");
    expect(mammothInputs.calls).toHaveLength(1);

    const input = mammothInputs.calls[0] as ConvertInput;
    const sizes: { compression: number; name: string; original: number }[] = [];

    unzipSync(new Uint8Array(input.arrayBuffer as ArrayBuffer), {
      filter: ({ compression, name, originalSize }) => {
        sizes.push({ compression, name, original: originalSize });

        return false;
      },
    });

    // Nothing inflates in jszip: every part is stored, and the lying part is
    // as long as it declared, not as long as its stream.
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.every(({ compression }) => compression === 0)).toBe(true);
    expect(
      sizes.find(({ name }) => name === "word/document.xml")?.original,
    ).toBe(1000);
    // The Node build reads `buffer`: the same bounded bytes.
    expect(input.buffer?.byteLength).toBe(
      (input.arrayBuffer as ArrayBuffer).byteLength,
    );
  });

  it("still reads an honest DOCX through the repacked bytes", async () => {
    const { parsed } = await parse(
      buildDocx({ body: paragraph("Hello", "Heading1") }),
    );

    expect(getContent(parsed)).toContain("Hello");
    expect(mammothInputs.calls).toHaveLength(1);
  });
});

// ADR-0025, decision 14: the 380 kB mammoth chunk belongs to the import
// dialog's lazy import(), never to the pages.
describe("mammoth is loaded only through import()", () => {
  const root = join(__dirname, "..", "..", "..", "..");
  const walk = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);

      if (entry.isDirectory()) {
        return entry.name === "node_modules" || entry.name === ".next"
          ? []
          : walk(path);
      }

      return /\.(?:ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)
        ? [path]
        : [];
    });

  it("is named by one source file, by a dynamic import", () => {
    const users = walk(root).filter((path) =>
      /from\s+["']mammoth["']|require\(["']mammoth["']\)|import\(["']mammoth["']\)/.test(
        readFileSync(path, "utf8"),
      ),
    );

    expect(users.map((path) => path.slice(root.length))).toEqual([
      "/_pages/documents/libs/import-document/parse-docx-file.ts",
    ]);
    expect(readFileSync(users[0] ?? "", "utf8")).toMatch(/import\("mammoth"\)/);
    expect(readFileSync(users[0] ?? "", "utf8")).not.toMatch(
      /from\s+["']mammoth["']/,
    );
  });

  it("is reached from the dialog only through import()", () => {
    const dialog = readFileSync(
      join(
        root,
        "_pages/documents/libs/components/import-documents-dialog/import-documents-dialog.tsx",
      ),
      "utf8",
    );

    expect(dialog).toMatch(
      /await import\("\.\.\/\.\.\/import-document\/import-document"\)/,
    );
    expect(dialog).not.toMatch(
      /from\s+["'][^"']*import-document\/import-document["']/,
    );
  });
});
