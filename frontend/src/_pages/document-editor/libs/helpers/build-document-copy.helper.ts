import {
  checkYjsDocument,
  COLLABORATION_FRAGMENT_NAME,
  DEFAULT_DOCUMENT_TITLE,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentCreateValidationSchema,
  encodeCollaborationState,
  repairDocumentContent,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { applyUpdate, Doc, encodeStateAsUpdate } from "yjs";
import { type LocalCopy } from "~/libs/packages/local-copies/local-copies";

type JsonObject = Record<string, unknown>;

const COPY_TITLE_PREFIX = "Copy of ";

// The blocks getDocumentTitle looks into for the first heading: quotes,
// callouts and lists (through their items). Kept in step with its
// getHeadingCandidates.
const HEADING_CONTAINERS = new Set([
  "blockquote",
  "bulletList",
  "callout",
  "listItem",
  "orderedList",
]);

const isJsonObject = (value: unknown): value is JsonObject => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

// What an image or a file becomes in a copy (ADR-0022, decision 4): a
// paragraph with the file's name, or the picture's alt text. The copy is
// made from the local record before the document exists, and the source's
// access may be gone, so no file is copied: only the words stay.
const getAttachmentText = (node: JsonObject): string => {
  const attrs = node["attrs"];
  const label =
    isJsonObject(attrs) && node["type"] === "file"
      ? attrs["name"]
      : isJsonObject(attrs)
        ? attrs["alt"]
        : undefined;

  return typeof label === "string" && label.trim() !== ""
    ? label
    : node["type"] === "file"
      ? "File"
      : "Image";
};

const replaceAttachments = (node: unknown): unknown => {
  if (!isJsonObject(node)) {
    return node;
  }

  if (node["type"] === "image" || node["type"] === "file") {
    return {
      type: "paragraph",
      content: [{ type: "text", text: getAttachmentText(node) }],
    };
  }

  const content = node["content"];

  return Array.isArray(content)
    ? { ...node, content: content.map(replaceAttachments) }
    : node;
};

const getChildren = (node: JsonObject): unknown[] => {
  const content = node["content"];

  return Array.isArray(content) ? content : [];
};

// The first heading in document order, as getDocumentTitle finds it.
const findFirstHeading = (content: JsonObject): JsonObject | null => {
  const stack = [...getChildren(content)].reverse();

  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (!isJsonObject(node)) {
      continue;
    }

    if (node["type"] === "heading") {
      return node;
    }

    const type = node["type"];

    if (typeof type === "string" && HEADING_CONTAINERS.has(type)) {
      stack.push(...[...getChildren(node)].reverse());
    }
  }

  return null;
};

const getHeadingText = (heading: JsonObject): string => {
  return getChildren(heading)
    .map((inline) =>
      isJsonObject(inline) && typeof inline["text"] === "string"
        ? inline["text"]
        : "",
    )
    .join("");
};

// "Copy of " before the title getDocumentTitle reads: in the first
// heading's text, as plain text before its first inline. A heading with no
// text, or none at all, reads as "Untitled": the copy says "Copy of
// Untitled" in that heading, or in a heading put first.
const addCopyTitle = (content: JsonObject): JsonObject => {
  const copy = structuredClone(content);
  const heading = findFirstHeading(copy);
  const untitled = {
    type: "text",
    text: `${COPY_TITLE_PREFIX}${DEFAULT_DOCUMENT_TITLE}`,
  };

  if (heading === null) {
    copy["content"] = [
      { type: "heading", attrs: { level: 1 }, content: [untitled] },
      ...getChildren(copy),
    ];
  } else if (getHeadingText(heading).trim() === "") {
    heading["content"] = [untitled];
  } else {
    heading["content"] = [
      { type: "text", text: COPY_TITLE_PREFIX },
      ...getChildren(heading),
    ];
  }

  return copy;
};

// Every record whose base and updates Yjs reads whole, merged into one
// Y.Doc of its own. Each goes through a trial Y.Doc first, as when a page
// applies its copies: a cut-off update or one waiting for structs the
// record lacks is left out. null: no record could be read.
const mergeRecords = (
  records: readonly Pick<LocalCopy, "base" | "updates">[],
): Doc | null => {
  const merged = new Doc();
  let count = 0;

  for (const record of records) {
    const trial = new Doc();

    try {
      for (const update of [record.base, ...record.updates]) {
        applyUpdate(trial, update);
      }

      if (
        trial.store.pendingStructs === null &&
        trial.store.pendingDs === null
      ) {
        applyUpdate(merged, encodeStateAsUpdate(trial));
        count += 1;
      }
    } catch {
      // Not readable: left out of the copy.
    } finally {
      trial.destroy();
    }
  }

  if (count === 0) {
    merged.destroy();

    return null;
  }

  return merged;
};

// A new document made from a page's local copies (ADR-0014, decision 6):
// the state POST /documents gets, or null when the copy cannot be one.
// Built in a Y.Doc of its own from the records' base and updates — never
// from the page's Y.Doc, which after a reload with no room holds nothing
// from it, or on a viewer's page none of the copy, and never merged with
// a room, whose rebuilt structs would double the text. Then from its JSON,
// not the Y.Doc as it is: the copy is a new document that needs no struct
// in common with the room, and without the history of deletions its state
// is smaller, so it passes POST /documents' limit (1.5 MiB of base64)
// where a Y.Doc of 1.1–4 MiB would not. The JSON is repaired as a room
// would, checked by the content schema, titled "Copy of …", sanitized as
// the backend stores it, and built into a new Y.Doc that must pass the
// checks of POST /documents: checkYjsDocument and the create schema.
const buildDocumentCopy = (
  records: readonly Pick<LocalCopy, "base" | "updates">[],
): { state: string } | null => {
  const source = mergeRecords(records);

  if (source === null) {
    return null;
  }

  const json = replaceAttachments(
    yXmlFragmentToDocumentContent(
      source.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    ),
  );

  source.destroy();

  const parsed = documentContentValidationSchema.safeParse(
    repairDocumentContent(json),
  );

  if (!parsed.success) {
    return null;
  }

  const titled = documentContentValidationSchema.safeParse(
    addCopyTitle(sanitizeDocumentContent(parsed.data)),
  );

  if (!titled.success) {
    return null;
  }

  const copy = new Doc();

  try {
    documentContentToYXmlFragment(
      sanitizeDocumentContent(titled.data),
      copy.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );

    if (checkYjsDocument(copy) === null) {
      return null;
    }

    const request = documentCreateValidationSchema.safeParse({
      state: encodeCollaborationState(encodeStateAsUpdate(copy)),
    });

    return request.success ? { state: request.data.state } : null;
  } finally {
    copy.destroy();
  }
};

export { buildDocumentCopy };
