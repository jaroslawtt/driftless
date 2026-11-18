import { Node } from "@tiptap/pm/model";
import { getSchema, type JSONContent } from "@tiptap/react";
import { describe, expect, it } from "vitest";
import { getDocumentExtensions } from "../extensions/extensions";
import { getStartBlockType } from "./get-start-block-type.helper";

const schema = getSchema(getDocumentExtensions("Edited just now"));

const toNode = (content: JSONContent[]): Node => {
  return Node.fromJSON(schema, { type: "doc", content });
};

const text = (value: string): JSONContent[] => [{ type: "text", text: value }];

describe("getStartBlockType", () => {
  it("документ с заголовком в начале — его уровень", () => {
    expect(
      getStartBlockType(
        toNode([
          { type: "heading", attrs: { level: 1 }, content: text("Plan") },
          { type: "paragraph", content: text("Body") },
        ]),
      ),
    ).toBe("heading-1");
    expect(
      getStartBlockType(
        toNode([{ type: "heading", attrs: { level: 2 }, content: text("A") }]),
      ),
    ).toBe("heading-2");
  });

  it("абзац, блок кода и абзац внутри списка", () => {
    expect(
      getStartBlockType(toNode([{ type: "paragraph", content: text("Hi") }])),
    ).toBe("paragraph");
    expect(
      getStartBlockType(
        toNode([
          {
            type: "codeBlock",
            attrs: { language: "plaintext" },
            content: text("x"),
          },
        ]),
      ),
    ).toBe("code-block");
    expect(
      getStartBlockType(
        toNode([
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: text("One") }],
              },
            ],
          },
        ]),
      ),
    ).toBe("paragraph");
  });
});
