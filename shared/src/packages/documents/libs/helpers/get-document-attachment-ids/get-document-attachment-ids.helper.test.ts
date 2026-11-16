import { describe, expect, it } from "vitest";
import { getDocumentAttachmentIds } from "./get-document-attachment-ids.helper";

const A = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";
const B = "1b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e11";

describe("getDocumentAttachmentIds", () => {
  it("reads images and files nested in lists, quotes and callouts, once each, in document order", () => {
    const content = {
      type: "doc",
      content: [
        { type: "image", attrs: { attachmentId: B, alt: "" } },
        {
          type: "blockquote",
          content: [
            {
              type: "bulletList",
              content: [
                {
                  type: "listItem",
                  content: [
                    { type: "paragraph" },
                    {
                      type: "file",
                      attrs: { attachmentId: A, name: "a", size: 1 },
                    },
                  ],
                },
              ],
            },
          ],
        },
        { type: "image", attrs: { attachmentId: B, alt: "again" } },
      ],
    };

    expect(getDocumentAttachmentIds(content)).toEqual([B, A]);
  });

  it("ignores other nodes and keys that only look like references", () => {
    const content = {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { attachmentId: A } },
        {
          type: "codeBlock",
          content: [{ type: "text", text: `{"attachmentId":"${A}"}` }],
        },
        { type: "image", attrs: { alt: "no id" } },
        { type: "file", attrs: { attachmentId: 5 } },
      ],
    };

    expect(getDocumentAttachmentIds(content)).toEqual([]);
  });

  it("answers [] for anything that is not content", () => {
    for (const value of [null, undefined, 3, "x", [], {}]) {
      expect(getDocumentAttachmentIds(value)).toEqual([]);
    }
  });
});
