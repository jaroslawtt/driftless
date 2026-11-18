import {
  checkYjsDocument,
  cleanFileName,
  COLLABORATION_FRAGMENT_NAME,
  DEFAULT_DOCUMENT_TITLE,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentCreateValidationSchema,
  encodeCollaborationState,
  repairDocumentContent,
  sanitizeDocumentContent,
} from "@shared/index";
import { Doc, encodeStateAsUpdate, XmlElement, type XmlFragment } from "yjs";
import { PLACEHOLDER_PATTERN } from "../constants/import-placeholder.constant";
import {
  type ImportAttachment,
  type ImportLimits,
  type ImportRefusalReason,
} from "../types/types";
import { type JsonNode } from "./html-to-json.helper";
import { type PreparedAttachment } from "./prepare-import-dom.helper";

type BuiltDocument =
  | {
      attachments: ImportAttachment[];
      document: Doc;
      reason?: never;
      state: string;
      title: string;
    }
  | {
      attachments?: never;
      document?: never;
      reason: ImportRefusalReason;
      state?: never;
      title?: never;
    };

const encoder = new TextEncoder();

const isJsonNode = (value: unknown): value is JsonNode => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const getChildren = (node: JsonNode): unknown[] => {
  const content = node["content"];

  return Array.isArray(content) ? content : [];
};

const getText = (node: JsonNode): string => {
  return getChildren(node)
    .map((child) =>
      isJsonNode(child) && typeof child["text"] === "string"
        ? child["text"]
        : "",
    )
    .join("");
};

// The title is the file's first heading when the text starts with one, else
// a level-1 heading with the file's name without its extension is put first.
// A heading that is not the first block would be the title for the backend
// but not the editor's first line, so only the first block counts.
const addFileTitle = (content: JsonNode, fileName: string): JsonNode => {
  const [first] = getChildren(content);

  if (
    isJsonNode(first) &&
    first["type"] === "heading" &&
    getText(first).trim() !== ""
  ) {
    return content;
  }

  const base = fileName.replace(/\.[^./\\]+$/, "");
  const title =
    cleanFileName({ maxBytes: 200, value: base }) ?? DEFAULT_DOCUMENT_TITLE;

  return {
    ...content,
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: title }],
      },
      ...getChildren(content),
    ],
  };
};

// The text of the first block, which addFileTitle made a heading.
const getTitle = (content: JsonNode): string => {
  const [first] = getChildren(content);
  const text = isJsonNode(first)
    ? getText(first).replace(/\s+/g, " ").trim()
    : "";

  return text === "" ? DEFAULT_DOCUMENT_TITLE : text;
};

type Found = { index: number; path: number[] };

// Gives each placeholder paragraph its text ("Image not imported: <name>")
// and records where it stands, as the indexes of `content` arrays from the
// document down.
const fillPlaceholders = (
  content: JsonNode,
  attachments: readonly PreparedAttachment[],
): { found: Found[]; json: JsonNode } => {
  const found: Found[] = [];

  const visit = (node: unknown, path: number[]): unknown => {
    if (!isJsonNode(node)) {
      return node;
    }

    const children = getChildren(node);
    const [only] = children;
    const match =
      node["type"] === "paragraph" &&
      children.length === 1 &&
      isJsonNode(only) &&
      typeof only["text"] === "string"
        ? PLACEHOLDER_PATTERN.exec(only["text"])
        : null;
    const attachment =
      match === null ? undefined : attachments[Number(match[1])];

    if (match !== null && attachment !== undefined) {
      found.push({ index: Number(match[1]), path });

      return {
        ...node,
        content: [
          {
            type: "text",
            text: `${attachment.kind === "file" ? "File" : "Image"} not imported: ${attachment.name}`,
          },
        ],
      };
    }

    return Array.isArray(node["content"])
      ? {
          ...node,
          content: node["content"].map((child, index) =>
            visit(child, [...path, index]),
          ),
        }
      : node;
  };

  return { found, json: visit(content, []) as JsonNode };
};

const findElement = (
  fragment: XmlFragment,
  path: readonly number[],
): XmlElement | null => {
  let node: XmlElement | XmlFragment = fragment;

  for (const index of path) {
    const child: unknown = node.get(index);

    if (!(child instanceof XmlElement)) {
      return null;
    }

    node = child;
  }

  return node instanceof XmlElement && node.nodeName === "paragraph"
    ? node
    : null;
};

const measure = (json: unknown): number => {
  return encoder.encode(JSON.stringify(json)).length;
};

// The imported text as the state POST /documents takes (ADR-0025,
// decision 2), after buildDocumentCopy: the JSON is repaired as a room
// would, checked by the content schema, sanitized as the backend stores it
// (a refused link never reaches the store), titled, built into a new Y.Doc
// and checked as POST /documents checks. Over the limits is a refusal of
// the whole file, never a cut.
const buildImportedDocument = ({
  attachments,
  fileName,
  json,
  limits,
}: {
  attachments: readonly PreparedAttachment[];
  fileName: string;
  json: JsonNode;
  limits: ImportLimits;
}): BuiltDocument => {
  const repaired = repairDocumentContent(json);

  if (measure(repaired) > limits.contentMaxBytes) {
    return { reason: "too-large" };
  }

  const parsed = documentContentValidationSchema.safeParse(repaired);

  if (!parsed.success) {
    return { reason: "invalid" };
  }

  const { found, json: filled } = fillPlaceholders(
    addFileTitle(sanitizeDocumentContent(parsed.data), fileName),
    attachments,
  );

  if (found.length !== attachments.length) {
    return { reason: "invalid" };
  }

  if (measure(filled) > limits.contentMaxBytes) {
    return { reason: "too-large" };
  }

  const titled = documentContentValidationSchema.safeParse(filled);

  if (!titled.success) {
    return { reason: "invalid" };
  }

  const document = new Doc();
  const fragment = document.getXmlFragment(COLLABORATION_FRAGMENT_NAME);
  const refuse = (reason: ImportRefusalReason): BuiltDocument => {
    document.destroy();

    return { reason };
  };

  documentContentToYXmlFragment(sanitizeDocumentContent(titled.data), fragment);

  if (checkYjsDocument(document) === null) {
    return refuse("invalid");
  }

  const state = encodeCollaborationState(encodeStateAsUpdate(document));

  if (state.length > limits.stateMaxLength) {
    return refuse("too-large");
  }

  if (!documentCreateValidationSchema.safeParse({ state }).success) {
    return refuse("invalid");
  }

  const placed: ImportAttachment[] = [];

  for (const { index, path } of found) {
    const source = attachments[index];
    const placeholder = findElement(fragment, path);

    if (source === undefined || placeholder === null) {
      return refuse("invalid");
    }

    placed[index] = { ...source, placeholder };
  }

  return {
    attachments: placed,
    document,
    state,
    title: getTitle(filled),
  };
};

export { buildImportedDocument };
