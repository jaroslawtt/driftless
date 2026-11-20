import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
} from "@shared/index";
import { describe, expect, it } from "vitest";
import { Doc, XmlElement } from "yjs";
import { getCurrentDocumentContent } from "./get-current-document-content.helper";

const paragraph = (text: string) => {
  return {
    type: "paragraph" as const,
    content: [{ type: "text" as const, text }],
  };
};

describe("getCurrentDocumentContent", () => {
  it("reads the Y.Doc as it is now, unsent changes included, and does not write to it", () => {
    const document = new Doc();
    const fragment = document.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

    documentContentToYXmlFragment(
      { type: "doc", content: [paragraph("one")] },
      fragment,
    );

    const before = document.store.clients.size;

    expect(getCurrentDocumentContent(document)).toMatchObject({
      type: "doc",
      content: [paragraph("one")],
    });

    fragment.delete(0, fragment.length);
    documentContentToYXmlFragment(
      { type: "doc", content: [paragraph("two")] },
      fragment,
    );

    expect(getCurrentDocumentContent(document)).toMatchObject({
      content: [paragraph("two")],
    });
    expect(before).toBe(1);
  });

  it("repairs an empty document to one the schema accepts", () => {
    expect(getCurrentDocumentContent(new Doc())).toMatchObject({
      type: "doc",
    });
  });

  it("is null when the document does not pass the content schema", () => {
    const document = new Doc();
    const fragment = document.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

    fragment.insert(0, [new XmlElement("notABlock")]);

    expect(getCurrentDocumentContent(document)).toBeNull();
  });
});
