import {
  allocateExportName,
  contentToHtml,
  contentToMarkdown,
  type DocumentContent,
  getExportFileName,
} from "@shared/index";
import { describe, expect, test } from "bun:test";

// The export serializers are plain TypeScript in `shared` (ADR-0025): the
// backend routes of tickets 03 and 04 call them under Bun, so this checks that
// they import and run here (mdast-util-to-markdown is resolved by Bun too).

const content: DocumentContent = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Plan" }],
    },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "a " },
        { type: "text", text: "bold", marks: [{ type: "bold" }] },
        { type: "text", text: " <b>" },
      ],
    },
  ],
};

describe("export serializers under Bun", () => {
  test("contentToMarkdown writes Markdown", () => {
    const result = contentToMarkdown(content, { attachments: new Map() });

    expect(result.text).toBe("# Plan\n\na **bold** \\<b>\n");
    expect(result.assets).toEqual([]);
  });

  test("contentToHtml writes a document with a CSP and no script", () => {
    const { text } = contentToHtml(content, { attachments: new Map() });

    expect(text).toContain("<h1>Plan</h1>");
    expect(text).toContain("Content-Security-Policy");
    expect(text).toContain("&lt;b&gt;");
    expect(text).not.toContain("<script");
  });

  test("the names of export files are safe and numbered", () => {
    const taken = new Set<string>();

    expect(getExportFileName("CON")).toBe("_CON");
    expect(allocateExportName({ taken, title: "Plan" })).toBe("Plan");
    expect(allocateExportName({ taken, title: "Plan" })).toBe("Plan (2)");
  });
});
