import { describe, expect, it } from "vitest";
import {
  allocateExportName,
  contentToHtml,
  contentToMarkdown,
  getExportFileName,
} from "./libs/helpers/helpers";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentExportOptions,
  type DocumentInlineNode,
  type DocumentMark,
  type DocumentParagraphNode,
} from "./libs/types/types";

// Выгрузка документа в Markdown и HTML (ADR-0025, тикет export-import/02).

const IMAGE_ID = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";
const FILE_ID = "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21";

const NO_ATTACHMENTS: DocumentExportOptions = { attachments: new Map() };

const ATTACHMENTS: DocumentExportOptions = {
  attachments: new Map([
    [IMAGE_ID, { name: "chart.png", isAvailable: true }],
    [FILE_ID, { name: "report.pdf", isAvailable: true }],
  ]),
};

// Test expectations hold double quotes as apostrophes: Prettier and the
// `quotes` rule rewrite a string with an escaped quote into each other.
const dq = (value: string): string => {
  return value.replaceAll("'", String.fromCharCode(34));
};

const doc = (...content: DocumentBlockNode[]): DocumentContent => {
  return { type: "doc", content };
};

const plain = (value: string): DocumentInlineNode => {
  return { type: "text", text: value };
};

const marked = (value: string, mark: DocumentMark): DocumentInlineNode => {
  return { type: "text", text: value, marks: [mark] };
};

const paragraph = (...content: DocumentInlineNode[]): DocumentParagraphNode => {
  return { type: "paragraph", content };
};

const listItem = (
  value: string,
): DocumentBlockNode & { type: "bulletList" } => {
  return {
    type: "bulletList",
    content: [
      {
        type: "listItem",
        content: [{ type: "paragraph", content: [plain(value)] }],
      },
    ],
  };
};

type Cell = Extract<
  DocumentBlockNode,
  { type: "table" }
>["content"][number] extends {
  content?: (infer C)[];
}
  ? C
  : never;

const cell = (
  value: string,
  type: Cell["type"] = "tableCell",
  attrs: Partial<Cell["attrs"]> = {},
): Cell => {
  return {
    type,
    attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs },
    content: [{ type: "paragraph", content: [plain(value)] }],
  };
};

const imageNode = (): DocumentBlockNode => {
  return { type: "image", attrs: { attachmentId: IMAGE_ID, alt: "A chart" } };
};

const fileNode = (): DocumentBlockNode => {
  return {
    type: "file",
    attrs: { attachmentId: FILE_ID, name: "report.pdf", size: 2048 },
  };
};

const markdown = (...content: DocumentBlockNode[]): string => {
  return contentToMarkdown(doc(...content), NO_ATTACHMENTS).text;
};

const html = (...content: DocumentBlockNode[]): string => {
  return contentToHtml(doc(...content), NO_ATTACHMENTS).text;
};

describe("contentToMarkdown", () => {
  it("writes headings, paragraphs and marks", () => {
    expect(
      markdown(
        { type: "heading", attrs: { level: 1 }, content: [plain("Title")] },
        { type: "heading", attrs: { level: 3 }, content: [plain("Deep")] },
        paragraph(
          marked("bold", { type: "bold" }),
          plain(" "),
          marked("italic", { type: "italic" }),
          plain(" "),
          marked("strike", { type: "strike" }),
          plain(" "),
          marked("code", { type: "code" }),
          plain(" "),
          marked("link", { type: "link", attrs: { href: "https://a.test/" } }),
        ),
      ),
    ).toBe(
      "# Title\n\n### Deep\n\n**bold** _italic_ ~~strike~~ `code` [link](https://a.test/)\n",
    );
  });

  it("loses underline and highlight but keeps the text", () => {
    expect(
      markdown(
        paragraph(
          marked("under", { type: "underline" }),
          plain(" "),
          marked("lit", { type: "highlight", attrs: { color: "green" } }),
        ),
      ),
    ).toBe("under lit\n");
  });

  it("keeps whitespace outside emphasis", () => {
    expect(
      markdown(
        paragraph(plain("a"), marked(" bold ", { type: "bold" }), plain("b")),
      ),
    ).toBe("a **bold** b\n");
  });

  it("drops a link the link rules refuse", () => {
    expect(
      markdown(
        paragraph(
          marked("x", { type: "link", attrs: { href: "javascript:alert(1)" } }),
        ),
      ),
    ).toBe("x\n");
  });

  it("writes lists, a start number and a checklist", () => {
    expect(markdown(listItem("One"))).toBe("- One\n");
    expect(
      markdown({
        type: "orderedList",
        attrs: { start: 3, type: "a" },
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [plain("Third")] }],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [plain("Fourth")] }],
          },
        ],
      }),
    ).toBe("3. Third\n4. Fourth\n");
    expect(
      markdown({
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [{ type: "paragraph", content: [plain("Done")] }],
          },
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [{ type: "paragraph", content: [plain("To do")] }],
          },
        ],
      }),
    ).toBe("- [x] Done\n- [ ] To do\n");
  });

  it("writes a quote, a divider and a code block with its language", () => {
    expect(
      markdown(
        { type: "blockquote", content: [paragraph(plain("Quote"))] },
        { type: "horizontalRule" },
        {
          type: "codeBlock",
          attrs: { language: "typescript" },
          content: [{ type: "text", text: "const a = 1;" }],
        },
        {
          type: "codeBlock",
          attrs: { language: "plaintext" },
          content: [{ type: "text", text: "plain" }],
        },
      ),
    ).toBe(
      "> Quote\n\n---\n\n```typescript\nconst a = 1;\n```\n\n```\nplain\n```\n",
    );
  });

  it("writes a callout as a GitHub alert", () => {
    expect(
      markdown(
        {
          type: "callout",
          attrs: { variant: "info" },
          content: [paragraph(plain("Note text"))],
        },
        {
          type: "callout",
          attrs: { variant: "warning" },
          content: [paragraph(plain("Careful"))],
        },
      ),
    ).toBe("> [!NOTE]\n>\n> Note text\n\n> [!WARNING]\n>\n> Careful\n");
  });

  it("writes a table with a header row, a merged cell and <br> in a cell", () => {
    const merged: Cell = {
      type: "tableCell",
      attrs: { colspan: 2, rowspan: 1, colwidth: [120, 0] },
      content: [
        { type: "paragraph", content: [plain("First")] },
        { type: "paragraph", content: [plain("Second")] },
      ],
    };

    expect(
      markdown({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [cell("Name", "tableHeader"), cell("Role", "tableHeader")],
          },
          { type: "tableRow", content: [merged] },
        ],
      }),
    ).toBe(
      "| Name            | Role |\n| --------------- | ---- |\n| First<br>Second |      |\n",
    );
  });

  it("escapes Markdown characters in text", () => {
    const output = markdown(
      paragraph(plain("*not bold* [a](b) <script> # 1.")),
    );

    expect(output).toContain("\\<script>");
    expect(output).toContain("\\*not bold\\*");
    expect(output).toContain("\\[a]");
  });

  it("links an image and a file under assets/", () => {
    const result = contentToMarkdown(doc(imageNode(), fileNode()), ATTACHMENTS);

    expect(result.text).toBe(
      `![A chart](assets/${IMAGE_ID}-chart.png)\n\n[report.pdf](assets/${FILE_ID}-report.pdf)\n`,
    );
    expect(result.assets).toEqual([
      { attachmentId: IMAGE_ID, path: `assets/${IMAGE_ID}-chart.png` },
      { attachmentId: FILE_ID, path: `assets/${FILE_ID}-report.pdf` },
    ]);
    expect(result.report).toEqual([]);
  });

  it("writes asset names without the characters Windows refuses", () => {
    const result = contentToMarkdown(doc(fileNode()), {
      attachments: new Map([
        [FILE_ID, { name: "a:b?c*d\u0022e<f>g|h.pdf", isAvailable: true }],
      ]),
    });

    expect(result.assets).toEqual([
      { attachmentId: FILE_ID, path: `assets/${FILE_ID}-a_b_c_d_e_f_g_h.pdf` },
    ]);
  });

  it("names an unavailable file in the text and in the report", () => {
    const result = contentToMarkdown(doc(imageNode(), fileNode()), {
      attachments: new Map([
        [IMAGE_ID, { name: "chart.png", isAvailable: false }],
      ]),
    });

    expect(result.text).toBe(
      "File unavailable: chart.png\n\nFile unavailable: report.pdf\n",
    );
    expect(result.assets).toEqual([]);
    expect(result.report).toEqual([
      `File unavailable: chart.png (${IMAGE_ID})`,
      `File unavailable: report.pdf (${FILE_ID})`,
    ]);
  });

  it("has an empty asset list for a document without attachments", () => {
    expect(
      contentToMarkdown(doc(paragraph(plain("Hi"))), NO_ATTACHMENTS).assets,
    ).toEqual([]);
  });

  it("encodes characters that break a URL in the link, not in the path", () => {
    const result = contentToMarkdown(doc(fileNode()), {
      attachments: new Map([
        [FILE_ID, { name: "a b#c(1).pdf", isAvailable: true }],
      ]),
    });

    expect(result.assets[0]?.path).toBe(`assets/${FILE_ID}-a b#c(1).pdf`);
    expect(result.text).toContain(`assets/${FILE_ID}-a%20b%23c%281%29.pdf`);
  });
});

describe("contentToHtml", () => {
  it("is a full document with a CSP meta and no script", () => {
    const output = html(paragraph(plain("Hi")));

    expect(output).toContain("<!DOCTYPE html>");
    expect(output).toContain(
      "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
    );
    expect(output).toContain(dq("http-equiv='Content-Security-Policy'"));
    expect(output).toContain("<style>");
    expect(output).not.toContain("<script");
  });

  it("escapes text", () => {
    const output = html(paragraph(plain("<script>alert(1)</script> & more")));

    expect(output).not.toContain("<script>");
    expect(output).toContain(
      "&lt;script&gt;alert(1)&lt;/script&gt; &amp; more",
    );
  });

  it("keeps javascript: links out of href", () => {
    const output = html(
      paragraph(
        marked("bad", { type: "link", attrs: { href: "javascript:alert(1)" } }),
        marked("good", { type: "link", attrs: { href: "https://a.test/" } }),
      ),
    );

    expect(output).not.toContain("javascript:");
    expect(output).toContain(dq("href='https://a.test/'"));
    expect(output).toContain("bad");
  });

  it("writes every mark as the editor does", () => {
    const output = html(
      paragraph(
        marked("b", { type: "bold" }),
        marked("i", { type: "italic" }),
        marked("s", { type: "strike" }),
        marked("u", { type: "underline" }),
        marked("c", { type: "code" }),
        marked("h", { type: "highlight", attrs: { color: "blue" } }),
      ),
    );

    for (const part of [
      "<strong>b</strong>",
      "<em>i</em>",
      "<s>s</s>",
      "<u>u</u>",
      dq("<code translate='no'>c</code>"),
      dq("<mark data-color='blue'>h</mark>"),
    ]) {
      expect(output).toContain(part);
    }
  });

  it("writes blocks as the editor does", () => {
    const output = html(
      {
        type: "heading",
        attrs: { level: 2, textAlign: "center" },
        content: [plain("H")],
      },
      {
        type: "callout",
        attrs: { variant: "warning" },
        content: [paragraph(plain("W"))],
      },
      {
        type: "orderedList",
        attrs: { start: 3, type: "a" },
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [plain("x")] }],
          },
        ],
      },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [{ type: "paragraph", content: [plain("t")] }],
          },
        ],
      },
      {
        type: "codeBlock",
        attrs: { language: "json" },
        content: [{ type: "text", text: dq("{'a':1}") }],
      },
      { type: "horizontalRule" },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              cell("A", "tableHeader", { colwidth: [120] }),
              cell("B", "tableHeader"),
            ],
          },
        ],
      },
    );

    for (const part of [
      dq("<h2 style='text-align: center;'>H</h2>"),
      dq(
        "<aside data-type='callout' role='note' data-variant='warning' aria-label='Warning'><p>W</p></aside>",
      ),
      dq("<ol start='3' type='a'><li><p>x</p></li></ol>"),
      dq("data-checked='true'"),
      dq("data-type='taskItem'"),
      dq("<pre><code class='language-json'>{&quot;a&quot;:1}</code></pre>"),
      "<hr>",
      dq("<col style='width: 120px;'><col style='min-width: 80px;'>"),
      dq(
        "<th scope='col' colspan='1' rowspan='1' colwidth='120'><p>A</p></th>",
      ),
    ]) {
      expect(output).toContain(part);
    }
  });

  it("links an image and a file under assets/", () => {
    const result = contentToHtml(doc(imageNode(), fileNode()), ATTACHMENTS);

    expect(result.text).toContain(
      `<img src="assets/${IMAGE_ID}-chart.png" alt="A chart"`,
    );
    expect(result.text).toContain(`href="assets/${FILE_ID}-report.pdf"`);
    expect(result.text).toContain(dq("data-type='image'"));
    expect(result.text).toContain(dq("data-type='file'"));
    expect(result.assets.map((asset) => asset.path)).toEqual([
      `assets/${IMAGE_ID}-chart.png`,
      `assets/${FILE_ID}-report.pdf`,
    ]);
  });

  it("names an unavailable attachment and reports it", () => {
    const result = contentToHtml(doc(imageNode(), fileNode()), NO_ATTACHMENTS);

    expect(result.text).toContain("File unavailable: A chart");
    expect(result.text).toContain("File unavailable: report.pdf");
    expect(result.text).not.toContain("<img");
    expect(result.assets).toEqual([]);
    expect(result.report).toHaveLength(2);
  });
});

describe("export file names", () => {
  it("never returns a reserved Windows name", () => {
    for (const name of [
      "CON",
      "con",
      "PRN",
      "AUX",
      "NUL",
      "COM1",
      "LPT9",
      "con.txt",
    ]) {
      expect(getExportFileName(name)).toBe(`_${name}`);
    }

    expect(getExportFileName("CONSOLE")).toBe("CONSOLE");
    expect(getExportFileName("COM10")).toBe("COM10");
  });

  it("does not leave its folder", () => {
    const result = getExportFileName("../x");

    expect(result).not.toContain("/");
    expect(result).not.toMatch(/^\./);
    expect(getExportFileName("a\\..\\b")).not.toContain("\\");
  });

  it("replaces what Windows refuses and never returns an empty name", () => {
    expect(getExportFileName(dq("a<b>c:d'e|f?g*h"))).toBe("a_b_c_d_e_f_g_h");
    expect(getExportFileName("  ...  ")).toBe("Untitled");
    expect(getExportFileName("")).toBe("Untitled");
  });

  it("cuts a long title", () => {
    expect(
      new TextEncoder().encode(getExportFileName("я".repeat(500))).byteLength,
    ).toBeLessThanOrEqual(120);
  });

  it("numbers repeats in one folder", () => {
    const taken = new Set<string>();
    const names = ["Plan", "Plan", "plan", "Other"].map((title) =>
      allocateExportName({ taken, title, extension: ".md" }),
    );

    expect(names).toEqual([
      "Plan.md",
      "Plan (2).md",
      "plan (3).md",
      "Other.md",
    ]);
  });
});
