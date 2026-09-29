import { describe, expect, it } from "vitest";
import { toPlainDocumentContent } from "./to-plain-document-content.helper";

describe("toPlainDocumentContent", () => {
  it("объекты без прототипа (attrs ProseMirror) становятся простыми, значения те же", () => {
    const attrs = Object.assign(Object.create(null) as object, { level: 1 });
    const mark = Object.assign(Object.create(null) as object, {
      href: "https://example.com",
    });
    const content = {
      type: "doc",
      content: [
        { type: "heading", attrs, content: [{ type: "text", text: "Plan" }] },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "site",
              marks: [{ type: "link", attrs: mark }],
            },
          ],
        },
      ],
    };

    const plain = toPlainDocumentContent(content);
    const heading = plain.content?.[0];
    const link = plain.content?.[1]?.content?.[0]?.marks?.[0];

    expect(plain).toEqual(content);
    expect(plain).not.toBe(content);
    expect(Object.getPrototypeOf(heading?.attrs)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(link?.attrs)).toBe(Object.prototype);
  });
});
