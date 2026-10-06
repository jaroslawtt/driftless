import * as Y from "yjs";

type JsonObject = Record<string, unknown>;

// y-tiptap names a mark that may repeat on one text `<name>--<hash>`
// (its yattr2markname); the name is what comes before the hash.
const HASHED_MARK_NAME = /^(.*)--[a-zA-Z0-9+/=]{8}$/;

// A child the editor never writes (a Y.XmlHook, a foreign type): its type
// is not a node type, so the content schema refuses the document.
const UNKNOWN_NODE = { type: "#unknown" } as const;

const isJsonObject = (value: unknown): value is JsonObject => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

// A formatting attribute back into a mark. A mark without attributes is
// written without `attrs`, as the content schema wants it:
// yXmlFragmentToProsemirrorJSON writes `attrs: {}` on every mark. Any value
// other than an object (y-tiptap always writes one) is kept as `attrs`, so
// the schema refuses it.
const toMark = ([name, value]: [string, unknown]): JsonObject => {
  const type = HASHED_MARK_NAME.exec(name)?.[1] ?? name;

  if (isJsonObject(value) && Object.keys(value).length === 0) {
    return { type };
  }

  return { type, attrs: value };
};

// One text node per delta insert, its formatting turned back into marks.
// An insert that is not a string (an embed) stays as it is, and the schema
// refuses the text.
const fromYText = (text: Y.XmlText): JsonObject[] => {
  const delta: unknown[] = text.toDelta();

  return delta.filter(isJsonObject).map(({ attributes, insert }) => {
    const marks = isJsonObject(attributes)
      ? Object.entries(attributes).map(toMark)
      : [];

    return marks.length > 0
      ? { type: "text", text: insert, marks }
      : { type: "text", text: insert };
  });
};

const fromYChild = (child: unknown): JsonObject[] => {
  if (child instanceof Y.XmlText) {
    return fromYText(child);
  }

  if (child instanceof Y.XmlElement) {
    // fromYElement is declared below: elements and children hold each other.
    return [fromYElement(child)];
  }

  return [UNKNOWN_NODE];
};

// `attrs` and `content` are left out when empty, as in ProseMirror's JSON.
const fromYElement = (element: Y.XmlElement): JsonObject => {
  const attrs: JsonObject = element.getAttributes();
  const content = element.toArray().flatMap(fromYChild);

  return {
    type: element.nodeName,
    ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
    ...(content.length > 0 ? { content } : {}),
  };
};

// The Tiptap JSON of a document's Y.XmlFragment, without ProseMirror's
// schema (ADR-0010, decision 6): the inverse of documentContentToYXmlFragment
// and of y-tiptap's own writing. It only converts. The result comes from a
// Y.Doc that clients write to, so it is `unknown` until
// documentContentValidationSchema has checked it.
const yXmlFragmentToDocumentContent = (fragment: Y.XmlFragment): unknown => {
  return { type: "doc", content: fragment.toArray().flatMap(fromYChild) };
};

export { yXmlFragmentToDocumentContent };
