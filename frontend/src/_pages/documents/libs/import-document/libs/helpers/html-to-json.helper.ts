import { DOMParser as ProseMirrorDomParser } from "@tiptap/pm/model";
import { getSchema } from "@tiptap/react";
import { getDocumentExtensions } from "~/_pages/document-editor/libs/extensions/get-document-extensions";

type JsonNode = Record<string, unknown>;

// What generateJSON does, on a DOM that already went through the pass: the
// editor's own parse rules (getDocumentExtensions), so a table goes through
// getPastedCellLayout, a code block's language through getCodeBlockLanguage
// and a highlight keeps only a palette key. @tiptap/html is not a
// dependency, and its generateJSON is exactly this. What no rule reads
// becomes a paragraph of its text.
const htmlToJson = (body: HTMLElement): JsonNode => {
  const schema = getSchema(getDocumentExtensions(""));

  return ProseMirrorDomParser.fromSchema(schema)
    .parse(body)
    .toJSON() as JsonNode;
};

export { htmlToJson };
export type { JsonNode };
