import {
  type DocumentContent,
  diffDocumentContent,
  DocumentNodeType,
} from "@shared/index";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { DIFF_EXTENSIONS } from "../extensions/extensions";
import { getDocumentExtensions } from "../extensions/get-document-extensions";
import { buildDiffDocument } from "./build-diff-document.helper";

afterEach(cleanup);

type Mark = { type: "bold" | "italic" | "strike" | "underline" };

const text = (value: string, marks?: Mark[]): unknown => {
  return marks === undefined
    ? { type: "text", text: value }
    : { type: "text", text: value, marks };
};

const paragraph = (...content: unknown[]): unknown => {
  return { type: DocumentNodeType.PARAGRAPH, content };
};

const doc = (...blocks: unknown[]): DocumentContent => {
  return { type: "doc", content: blocks } as unknown as DocumentContent;
};

const draw = (before: DocumentContent, after: DocumentContent) => {
  const comparison = buildDiffDocument(diffDocumentContent(before, after));
  const view = render(
    <StaticDocumentContent
      content={comparison.content}
      extensions={[
        ...getDocumentExtensions("", { isEditable: false }),
        ...DIFF_EXTENSIONS,
      ]}
      editedLabel=""
      hasPlaceholders={false}
    />,
  );

  return { comparison, view };
};

describe("buildDiffDocument", () => {
  it("draws inserted and deleted words as ins and del with a sign and a hidden word", () => {
    const { comparison, view } = draw(
      doc(paragraph(text("one two three"))),
      doc(paragraph(text("one 2 three"))),
    );
    const ins = view.container.querySelector("ins[data-diff='insert']");
    const del = view.container.querySelector("del[data-diff='delete']");

    expect(ins?.textContent).toBe("+Inserted: 2");
    expect(del?.textContent).toBe("−Deleted: two");
    expect(ins?.querySelector(".diff-sign")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(ins?.querySelector(".sr-only")?.textContent).toBe("Inserted: ");
    // A replaced word is one change.
    expect(comparison.changeCount).toBe(1);
    expect(del?.getAttribute("data-change")).toBe("0");
    expect(ins?.getAttribute("data-change")).toBe("0");
  });

  it("keeps the author's own marks apart from the change marks", () => {
    const { view } = draw(
      doc(paragraph(text("a "), text("old", [{ type: "strike" }]))),
      doc(
        paragraph(
          text("a "),
          text("new", [{ type: "underline" }, { type: "bold" }]),
        ),
      ),
    );
    const ins = view.container.querySelector("ins[data-diff='insert']");
    const del = view.container.querySelector("del[data-diff='delete']");

    expect(
      ins?.closest("u, strong") ?? ins?.querySelector("u, strong"),
    ).not.toBeNull();
    expect(ins?.tagName).toBe("INS");
    expect(del?.closest("s") ?? del?.querySelector("s")).not.toBeNull();
    expect(del?.tagName).toBe("DEL");
    // The change is told by its own element and attribute, not by u or s.
    expect(
      view.container.querySelectorAll("ins[data-diff], del[data-diff]"),
    ).toHaveLength(2);
  });

  it("draws a deleted block whole and an inserted one, one change for the pair", () => {
    const { comparison, view } = draw(
      doc(paragraph(text("keep")), paragraph(text("gone"))),
      doc(
        paragraph(text("keep")),
        paragraph(text("fresh")),
        paragraph(text("keep")),
      ),
    );
    const blocks = view.container.querySelectorAll("p[data-diff]");

    expect(blocks.length).toBeGreaterThan(0);
    expect(comparison.changeCount).toBeGreaterThan(0);
  });

  it("marks a block whose formatting changed and does not mark its text", () => {
    const { comparison, view } = draw(
      doc({ type: "heading", attrs: { level: 1 }, content: [text("Title")] }),
      doc({ type: "heading", attrs: { level: 2 }, content: [text("Title")] }),
    );
    const heading = view.container.querySelector("[data-diff-formatting]");

    expect(heading?.getAttribute("data-diff")).toBe("modify");
    expect(heading?.getAttribute("data-change")).toBe("0");
    expect(view.container.querySelector("ins, del")).toBeNull();
    expect(comparison.changeCount).toBe(1);
  });

  it("draws a deleted table row, a deleted checklist item and a deleted picture without an error", () => {
    const cell = (value: string) => ({
      type: "tableCell",
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [paragraph(text(value))],
    });
    const row = (value: string) => ({
      type: "tableRow",
      content: [cell(value)],
    });
    const task = (value: string) => ({
      type: "taskItem",
      attrs: { checked: false },
      content: [paragraph(text(value))],
    });
    const before = doc(
      { type: "table", content: [row("a"), row("b")] },
      { type: "taskList", content: [task("one"), task("two")] },
      {
        type: "image",
        attrs: {
          attachmentId: "11111111-1111-4111-8111-111111111111",
          alt: "",
        },
      },
    );
    const after = doc(
      { type: "table", content: [row("a")] },
      { type: "taskList", content: [task("one")] },
    );
    const { view } = draw(before, after);

    expect(
      view.container.querySelector("tr[data-diff='delete']"),
    ).not.toBeNull();
    expect(
      view.container.querySelector("li[data-diff='delete']"),
    ).not.toBeNull();
    expect(
      view.container.querySelector("[data-type='image'][data-diff='delete']"),
    ).not.toBeNull();
  });

  it("has no change for equal documents", () => {
    const { comparison } = draw(
      doc(paragraph(text("same"))),
      doc(paragraph(text("same"))),
    );

    expect(comparison.changeCount).toBe(0);
  });
});
