import * as Y from "yjs";
import {
  type DocumentContent,
  type DocumentContentPayload,
} from "../../../../documents/documents";

// A node of Tiptap JSON, as loose as the conversion needs: every document
// the content schema accepts, stored or not, fits it.
type JsonNode = {
  attrs?: Readonly<Record<string, unknown>> | undefined;
  content?: readonly JsonNode[] | undefined;
  marks?:
    | readonly {
        attrs?: Readonly<Record<string, unknown>> | undefined;
        type: string;
      }[]
    | undefined;
  text?: string | undefined;
  type: string;
};

// Any attribute value but null, which is never written.
type ElementAttributes = Record<string, NonNullable<unknown>>;

// Y.XmlElement types its attributes as strings unless told otherwise, and
// Y.XmlFragment.insert takes only that default; Yjs stores any value it
// can encode, and y-tiptap writes numbers, booleans and arrays there too.
const setAttribute = (
  element: Y.XmlElement,
  key: string,
  value: NonNullable<unknown>,
): void => {
  (element as Y.XmlElement<ElementAttributes>).setAttribute(key, value);
};

const TEXT_NODE_TYPE = "text";

// Marks become the text's formatting attributes, `{ [markName]: attrs }`,
// as y-tiptap's marksToAttributes writes them: a mark without attributes
// is `{}`. None of the editor's marks may repeat on one text, so no name
// carries y-tiptap's `--<hash>` suffix for overlapping marks.
const toYAttributes = (marks: JsonNode["marks"]): Record<string, unknown> => {
  return Object.fromEntries(
    (marks ?? []).map((mark) => [mark.type, mark.attrs ?? {}]),
  );
};

// A run of neighbouring text nodes is one Y.XmlText with one delta insert
// per node (y-tiptap's createTypeFromTextNodes).
const toYText = (nodes: readonly JsonNode[]): Y.XmlText => {
  const text = new Y.XmlText();

  text.applyDelta(
    nodes.map((node) => ({
      insert: node.text ?? "",
      attributes: toYAttributes(node.marks),
    })),
  );

  return text;
};

const toYChildren = (
  nodes: readonly JsonNode[],
): (Y.XmlElement | Y.XmlText)[] => {
  const children: (Y.XmlElement | Y.XmlText)[] = [];
  let run: JsonNode[] = [];

  const flush = (): void => {
    if (run.length > 0) {
      children.push(toYText(run));
      run = [];
    }
  };

  for (const node of nodes) {
    if (node.type === TEXT_NODE_TYPE) {
      run.push(node);
      continue;
    }

    flush();
    // toYElement is declared below: elements and children hold each other.
    children.push(toYElement(node));
  }

  flush();

  return children;
};

// Every other node is a Y.XmlElement named by its type, with each attribute
// that is not null (y-tiptap's createTypeFromElementNode). Marks on an
// element (a line break inside bold text) are not kept, as in y-tiptap.
const toYElement = (node: JsonNode): Y.XmlElement => {
  const element = new Y.XmlElement(node.type);

  for (const [key, value] of Object.entries(node.attrs ?? {})) {
    if (value !== null && value !== undefined) {
      setAttribute(element, key, value);
    }
  }

  element.insert(0, toYChildren(node.content ?? []));

  return element;
};

// Builds a document's Y.XmlFragment from its Tiptap JSON, without
// ProseMirror's schema (ADR-0010, decision 6), in the shape y-tiptap gives
// the same JSON: the server opens a document saved before Yjs this way, and
// an editor bound to the fragment shows the same document. The blocks are
// appended to `fragment` in one transaction of its Y.Doc.
const documentContentToYXmlFragment = (
  content: DocumentContent | DocumentContentPayload,
  fragment: Y.XmlFragment,
): void => {
  const append = (): void => {
    fragment.insert(fragment.length, toYChildren(content.content));
  };

  if (fragment.doc === null) {
    append();

    return;
  }

  fragment.doc.transact(append);
};

export { documentContentToYXmlFragment };
