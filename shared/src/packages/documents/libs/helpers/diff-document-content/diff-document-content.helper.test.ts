import { describe, expect, it } from "vitest";
import {
  type DiffBlock,
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentDiff,
  type DocumentInlineNode,
  type DocumentParagraphNode,
  type DocumentTableCellNode,
} from "../../types/types";
import { diffDocumentContent } from "./diff-document-content.helper";

const doc = (...content: DocumentBlockNode[]): DocumentContent => {
  return { type: "doc", content };
};

const paragraph = (text: string): DocumentParagraphNode => {
  return text === ""
    ? { type: "paragraph" }
    : { type: "paragraph", content: [{ type: "text", text }] };
};

const inline = (...content: DocumentInlineNode[]): DocumentParagraphNode => {
  return { type: "paragraph", content };
};

const heading = (level: 1 | 2 | 3, text: string): DocumentBlockNode => {
  return {
    type: "heading",
    attrs: { level },
    content: [{ type: "text", text }],
  };
};

const kinds = (blocks: DiffBlock[]): string[] => {
  return blocks.map((block) => block.kind);
};

const textParts = (block: DiffBlock | undefined) => {
  if (block?.kind !== "modify" || block.body.type !== "text") {
    throw new Error("not a text modify");
  }

  return block.body.parts;
};

const modify = (block: DiffBlock | undefined) => {
  if (block?.kind !== "modify") {
    throw new Error(`expected modify, got ${block?.kind}`);
  }

  return block;
};

const before = (diff: DocumentDiff, index = 0) => modify(diff.blocks[index]);

const cell = (
  text: string,
  options: { colwidth?: number[] | null; header?: boolean } = {},
): DocumentTableCellNode => {
  return {
    type: options.header === true ? "tableHeader" : "tableCell",
    attrs: { colspan: 1, rowspan: 1, colwidth: options.colwidth ?? null },
    content: [paragraph(text)],
  };
};

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

describe("diffDocumentContent", () => {
  it("equal documents: every block equal, nothing counted", () => {
    const content = doc(heading(1, "Plan"), paragraph("one"), paragraph(""));
    const diff = diffDocumentContent(content, structuredClone(content));

    expect(kinds(diff.blocks)).toEqual(["equal", "equal", "equal"]);
    expect(diff.summary).toEqual({
      insertions: 0,
      deletions: 0,
      formatting: 0,
    });
    expect(diff.limited).toBe(false);
  });

  it("empty documents", () => {
    const diff = diffDocumentContent(doc(), doc());

    expect(diff.blocks).toEqual([]);
    expect(diff.summary).toEqual({
      insertions: 0,
      deletions: 0,
      formatting: 0,
    });
  });

  it("key order does not make a change", () => {
    const first = doc({
      type: "heading",
      attrs: { level: 1, textAlign: "center" },
      content: [{ type: "text", text: "a" }],
    });
    const second = doc({
      type: "heading",
      content: [{ text: "a", type: "text" }],
      attrs: { textAlign: "center", level: 1 },
    });

    expect(kinds(diffDocumentContent(first, second).blocks)).toEqual(["equal"]);
  });

  it("one word in a long paragraph is one change, not a replaced paragraph", () => {
    const words = Array.from({ length: 200 }, (_, index) => `word${index}`);
    const longer = words.join(" ");
    const edited = words.with(100, "CHANGED").join(" ");
    const diff = diffDocumentContent(
      doc(paragraph(longer)),
      doc(paragraph(edited)),
    );
    const parts = textParts(diff.blocks[0]);

    expect(parts.filter((part) => part.kind !== "equal")).toEqual([
      { kind: "delete", text: "word100" },
      { kind: "insert", text: "CHANGED" },
    ]);
    expect(diff.summary).toEqual({
      insertions: 1,
      deletions: 1,
      formatting: 0,
    });
    expect(diff.limited).toBe(false);
  });

  it("the text of both sides is rebuilt from the parts", () => {
    const diff = diffDocumentContent(
      doc(paragraph("The quick brown fox, jumps!")),
      doc(paragraph("The slow brown fox jumps over!")),
    );
    const parts = textParts(diff.blocks[0]);
    const join = (...wanted: string[]) =>
      parts
        .filter((part) => wanted.includes(part.kind))
        .map((part) => part.text)
        .join("");

    expect(join("equal", "delete")).toBe("The quick brown fox, jumps!");
    expect(join("equal", "insert")).toBe("The slow brown fox jumps over!");
  });

  it("inserts and deletes whole blocks", () => {
    const diff = diffDocumentContent(
      doc(paragraph("a"), paragraph("b")),
      doc(paragraph("a"), paragraph("new"), paragraph("b")),
    );

    expect(kinds(diff.blocks)).toEqual(["equal", "insert", "equal"]);
    expect(diff.summary.insertions).toBe(1);

    const back = diffDocumentContent(
      doc(paragraph("a"), paragraph("new"), paragraph("b")),
      doc(paragraph("a"), paragraph("b")),
    );

    expect(kinds(back.blocks)).toEqual(["equal", "delete", "equal"]);
    expect(back.summary.deletions).toBe(1);
  });

  it("a moved block is a delete and an insert", () => {
    const diff = diffDocumentContent(
      doc(paragraph("a"), paragraph("b"), paragraph("c")),
      doc(paragraph("b"), paragraph("c"), paragraph("a")),
    );

    expect(kinds(diff.blocks)).toEqual(["delete", "equal", "equal", "insert"]);
  });

  it("repeated identical blocks: the first of the equal ones is deleted", () => {
    const diff = diffDocumentContent(
      doc(paragraph(""), paragraph("x"), paragraph("")),
      doc(paragraph("x"), paragraph("")),
    );

    expect(kinds(diff.blocks)).toEqual(["delete", "equal", "equal"]);
  });

  it("a replaced paragraph is a modify of the same type", () => {
    const diff = diffDocumentContent(
      doc(paragraph("foo")),
      doc(paragraph("bar")),
    );

    expect(kinds(diff.blocks)).toEqual(["modify"]);
    expect(textParts(diff.blocks[0])).toEqual([
      { kind: "delete", text: "foo" },
      { kind: "insert", text: "bar" },
    ]);
  });

  it("another node type is a delete and an insert", () => {
    const diff = diffDocumentContent(
      doc(paragraph("Plan")),
      doc(heading(1, "Plan")),
    );

    expect(kinds(diff.blocks)).toEqual(["delete", "insert"]);
  });

  describe("node types", () => {
    it("heading level is formatting, the text stays equal", () => {
      const diff = diffDocumentContent(
        doc(heading(1, "Plan")),
        doc(heading(2, "Plan")),
      );
      const block = before(diff);

      expect(block.formatting).toBe(true);
      expect(textParts(block)).toEqual([{ kind: "equal", text: "Plan" }]);
      expect(diff.summary).toEqual({
        insertions: 0,
        deletions: 0,
        formatting: 1,
      });
    });

    it("alignment is formatting", () => {
      const diff = diffDocumentContent(
        doc({ type: "paragraph", content: [{ type: "text", text: "a" }] }),
        doc({
          type: "paragraph",
          attrs: { textAlign: "center" },
          content: [{ type: "text", text: "a" }],
        }),
      );

      expect(before(diff).formatting).toBe(true);
    });

    it("lists are compared by item", () => {
      const item = (text: string) => ({
        type: "listItem" as const,
        content: [paragraph(text)] as [DocumentParagraphNode],
      });
      const diff = diffDocumentContent(
        doc({ type: "bulletList", content: [item("one"), item("two")] }),
        doc({
          type: "bulletList",
          content: [item("one"), item("two!"), item("three")],
        }),
      );
      const list = before(diff);

      expect(list.body.type).toBe("children");

      if (list.body.type !== "children") {
        throw new Error("children expected");
      }

      expect(kinds(list.body.children)).toEqual(["equal", "modify", "insert"]);
      expect(list.formatting).toBe(false);
    });

    it("an ordered list's start is formatting", () => {
      const item = {
        type: "listItem" as const,
        content: [paragraph("a")] as [DocumentParagraphNode],
      };
      const diff = diffDocumentContent(
        doc({
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [item],
        }),
        doc({
          type: "orderedList",
          attrs: { start: 3, type: null },
          content: [item],
        }),
      );

      expect(before(diff).formatting).toBe(true);
    });

    it("a checklist's checkbox is formatting of the item", () => {
      const task = (checked: boolean) => ({
        type: "taskItem" as const,
        attrs: { checked },
        content: [paragraph("buy milk")],
      });
      const diff = diffDocumentContent(
        doc({ type: "taskList", content: [task(false)] }),
        doc({ type: "taskList", content: [task(true)] }),
      );
      const list = before(diff);

      expect(list.formatting).toBe(false);

      if (list.body.type !== "children") {
        throw new Error("children expected");
      }

      const item = modify(list.body.children[0]);

      expect(item.formatting).toBe(true);
      expect(diff.summary).toEqual({
        insertions: 0,
        deletions: 0,
        formatting: 1,
      });
    });

    it("a blockquote is compared by its blocks", () => {
      const diff = diffDocumentContent(
        doc({ type: "blockquote", content: [paragraph("a"), paragraph("b")] }),
        doc({ type: "blockquote", content: [paragraph("a"), paragraph("c")] }),
      );
      const quote = before(diff);

      if (quote.body.type !== "children") {
        throw new Error("children expected");
      }

      expect(kinds(quote.body.children)).toEqual(["equal", "modify"]);
    });

    it("a callout's variant is formatting", () => {
      const diff = diffDocumentContent(
        doc({
          type: "callout",
          attrs: { variant: "info" },
          content: [paragraph("n")],
        }),
        doc({
          type: "callout",
          attrs: { variant: "warning" },
          content: [paragraph("n")],
        }),
      );

      expect(before(diff).formatting).toBe(true);
    });

    it("a divider: equal, inserted, deleted", () => {
      const rule: DocumentBlockNode = { type: "horizontalRule" };

      expect(kinds(diffDocumentContent(doc(rule), doc(rule)).blocks)).toEqual([
        "equal",
      ]);
      expect(
        kinds(
          diffDocumentContent(doc(paragraph("a")), doc(paragraph("a"), rule))
            .blocks,
        ),
      ).toEqual(["equal", "insert"]);
      expect(
        kinds(
          diffDocumentContent(doc(rule, paragraph("a")), doc(paragraph("a")))
            .blocks,
        ),
      ).toEqual(["delete", "equal"]);
    });

    it("a table is compared by row and cell", () => {
      const row = (...cells: DocumentTableCellNode[]) => ({
        type: "tableRow" as const,
        content: cells,
      });
      const diff = diffDocumentContent(
        doc({
          type: "table",
          content: [
            row(cell("A", { header: true }), cell("B", { header: true })),
            row(cell("1"), cell("2")),
          ],
        }),
        doc({
          type: "table",
          content: [
            row(cell("A", { header: true }), cell("B", { header: true })),
            row(cell("1"), cell("2 changed")),
            row(cell("3"), cell("4")),
          ],
        }),
      );
      const table = before(diff);

      if (table.body.type !== "children") {
        throw new Error("children expected");
      }

      expect(kinds(table.body.children)).toEqual(["equal", "modify", "insert"]);

      const changedRow = modify(table.body.children[1]);

      if (changedRow.body.type !== "children") {
        throw new Error("children expected");
      }

      expect(kinds(changedRow.body.children)).toEqual(["equal", "modify"]);
    });

    it("a column width is formatting of the cell", () => {
      const table = (width: number) =>
        doc({
          type: "table",
          content: [
            { type: "tableRow", content: [cell("A", { colwidth: [width] })] },
          ],
        });
      const diff = diffDocumentContent(table(100), table(200));

      expect(diff.summary).toEqual({
        insertions: 0,
        deletions: 0,
        formatting: 1,
      });
      expect(diff.summary.insertions).toBe(0);
    });

    it("a cell that became a header cell is a deletion and an insertion", () => {
      const table = (header: boolean) =>
        doc({
          type: "table",
          content: [{ type: "tableRow", content: [cell("A", { header })] }],
        });
      const row = (() => {
        const table0 = before(diffDocumentContent(table(false), table(true)));

        if (table0.body.type !== "children") {
          throw new Error("children expected");
        }

        return modify(table0.body.children[0]);
      })();

      if (row.body.type !== "children") {
        throw new Error("children expected");
      }

      expect(kinds(row.body.children)).toEqual(["delete", "insert"]);
    });

    it("code is compared by line", () => {
      const code = (
        text: string,
        language: "plaintext" | "javascript" = "plaintext",
      ): DocumentBlockNode => ({
        type: "codeBlock",
        attrs: { language },
        content: [{ type: "text", text }],
      });
      const diff = diffDocumentContent(
        doc(code("a\nb\nc")),
        doc(code("a\nB\nc\nd")),
      );
      const block = before(diff);

      if (block.body.type !== "lines") {
        throw new Error("lines expected");
      }

      expect(block.body.lines).toEqual([
        { kind: "equal", text: "a" },
        { kind: "delete", text: "b" },
        { kind: "insert", text: "B" },
        { kind: "equal", text: "c" },
        { kind: "insert", text: "d" },
      ]);

      const language = before(
        diffDocumentContent(doc(code("a")), doc(code("a", "javascript"))),
      );

      expect(language.formatting).toBe(true);
    });

    it("an image: alt is formatting, another file is delete and insert", () => {
      const image = (attachmentId: string, alt: string): DocumentBlockNode => ({
        type: "image",
        attrs: { attachmentId, alt },
      });
      const altChange = diffDocumentContent(
        doc(image(ID_A, "old")),
        doc(image(ID_A, "new")),
      );

      expect(before(altChange).formatting).toBe(true);
      expect(before(altChange).body).toEqual({ type: "atom" });
      expect(
        kinds(
          diffDocumentContent(doc(image(ID_A, "")), doc(image(ID_B, "")))
            .blocks,
        ),
      ).toEqual(["delete", "insert"]);
    });

    it("a file: renamed is formatting, same file equal", () => {
      const file = (name: string): DocumentBlockNode => ({
        type: "file",
        attrs: { attachmentId: ID_A, name, size: 10 },
      });

      expect(
        kinds(
          diffDocumentContent(doc(file("a.txt")), doc(file("a.txt"))).blocks,
        ),
      ).toEqual(["equal"]);
      expect(
        before(diffDocumentContent(doc(file("a.txt")), doc(file("b.txt"))))
          .formatting,
      ).toBe(true);
    });

    it("a line break is a token", () => {
      const diff = diffDocumentContent(
        doc(inline({ type: "text", text: "a" }, { type: "text", text: "b" })),
        doc(
          inline(
            { type: "text", text: "a" },
            { type: "hardBreak" },
            { type: "text", text: "b" },
          ),
        ),
      );

      expect(textParts(diff.blocks[0])).toEqual([
        { kind: "equal", text: "a" },
        { kind: "insert", text: "\n" },
        { kind: "equal", text: "b" },
      ]);
    });
  });

  describe("marks", () => {
    it("bold on a word is formatting, the text is not marked changed", () => {
      const diff = diffDocumentContent(
        doc(paragraph("one two three")),
        doc(
          inline(
            { type: "text", text: "one " },
            { type: "text", text: "two", marks: [{ type: "bold" }] },
            { type: "text", text: " three" },
          ),
        ),
      );
      const block = before(diff);

      expect(block.formatting).toBe(true);
      expect(textParts(block).every((part) => part.kind === "equal")).toBe(
        true,
      );
      expect(diff.summary).toEqual({
        insertions: 0,
        deletions: 0,
        formatting: 1,
      });
    });

    it("a link with another href is formatting", () => {
      const link = (href: string) =>
        doc(
          inline({
            type: "text",
            text: "site",
            marks: [{ type: "link", attrs: { href } }],
          }),
        );
      const diff = diffDocumentContent(
        link("https://a.example/"),
        link("https://b.example/"),
      );

      expect(before(diff).formatting).toBe(true);
      expect(diff.summary.insertions + diff.summary.deletions).toBe(0);
    });

    it("a highlight colour is formatting", () => {
      const mark = (color: "yellow" | "green") =>
        doc(
          inline({
            type: "text",
            text: "x",
            marks: [{ type: "highlight", attrs: { color } }],
          }),
        );

      expect(
        before(diffDocumentContent(mark("yellow"), mark("green"))).formatting,
      ).toBe(true);
    });
  });

  describe("unicode", () => {
    const parts = (a: string, b: string) =>
      textParts(
        diffDocumentContent(doc(paragraph(a)), doc(paragraph(b))).blocks[0],
      );

    it("an emoji with a skin tone modifier is not split", () => {
      expect(parts("ok 👍 yes", "ok 👍🏽 yes")).toEqual([
        { kind: "equal", text: "ok " },
        { kind: "delete", text: "👍" },
        { kind: "insert", text: "👍🏽" },
        { kind: "equal", text: " yes" },
      ]);
    });

    it("a ZWJ family and a flag are single tokens", () => {
      const result = parts("a 👨‍👩‍👧 b 🇺🇦", "a 👨‍👩‍👦 b 🇺🇦");

      expect(result).toEqual([
        { kind: "equal", text: "a " },
        { kind: "delete", text: "👨‍👩‍👧" },
        { kind: "insert", text: "👨‍👩‍👦" },
        { kind: "equal", text: " b 🇺🇦" },
      ]);
    });

    it("a combining accent stays with its letter", () => {
      expect(parts("x é y", "x e y")).toEqual([
        { kind: "equal", text: "x " },
        { kind: "delete", text: "é" },
        { kind: "insert", text: "e" },
        { kind: "equal", text: " y" },
      ]);
    });

    it("Cyrillic words are words", () => {
      expect(parts("Привіт, світе мій", "Привіт, світе наш")).toEqual([
        { kind: "equal", text: "Привіт, світе " },
        { kind: "delete", text: "мій" },
        { kind: "insert", text: "наш" },
      ]);
    });
  });

  describe("work limit", () => {
    const many = (count: number, prefix: string) =>
      doc(
        ...Array.from({ length: count }, (_, index) =>
          paragraph(`${prefix} ${index}`),
        ),
      );

    it("too many changed blocks: matched by position, flag set", () => {
      const diff = diffDocumentContent(many(30, "old"), many(30, "new"), {
        limits: { blockMaxD: 10 },
      });

      expect(diff.limited).toBe(true);
      expect(diff.blocks).toHaveLength(30);
      expect(kinds(diff.blocks).every((kind) => kind === "modify")).toBe(true);
    });

    it("a paragraph over the word limit is replaced, flag set", () => {
      const first = Array.from({ length: 200 }, (_, index) => `a${index}`).join(
        " ",
      );
      const second = Array.from(
        { length: 200 },
        (_, index) => `b${index}`,
      ).join(" ");
      const diff = diffDocumentContent(
        doc(paragraph(first)),
        doc(paragraph(second)),
        {
          limits: { wordMaxD: 50 },
        },
      );

      expect(diff.limited).toBe(true);
      expect(before(diff).body).toEqual({ type: "replaced" });
      expect(diff.summary).toEqual({
        insertions: 1,
        deletions: 1,
        formatting: 0,
      });
    });

    it("the document budget replaces the blocks after it is spent", () => {
      const diff = diffDocumentContent(
        many(20, "alpha beta gamma"),
        many(20, "alpha delta gamma"),
        {
          limits: { wordBudget: 20 },
        },
      );

      expect(diff.limited).toBe(true);
      expect(
        diff.blocks.some(
          (block) => block.kind === "modify" && block.body.type === "replaced",
        ),
      ).toBe(true);
    });

    it("a big input with almost everything changed is bounded", () => {
      const started = performance.now();
      const diff = diffDocumentContent(
        many(6000, "old text of"),
        many(6000, "completely different text"),
      );

      expect(diff.blocks.length).toBeGreaterThan(0);
      expect(performance.now() - started).toBeLessThan(5000);
    });
  });

  it("is deterministic", () => {
    const first = doc(
      paragraph("a"),
      paragraph(""),
      paragraph("b"),
      paragraph(""),
    );
    const second = doc(
      paragraph(""),
      paragraph("c"),
      paragraph("a"),
      paragraph(""),
    );

    expect(JSON.stringify(diffDocumentContent(first, second))).toBe(
      JSON.stringify(
        diffDocumentContent(structuredClone(first), structuredClone(second)),
      ),
    );
  });
});
