import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COLLABORATION_FRAGMENT_NAME } from "@shared/index";
import { afterEach, describe, expect, it } from "vitest";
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
