const ATTACHMENT_NODE_TYPES = new Set(["image", "file"]);

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null;
};

// Every `attachmentId` of the `image` and `file` nodes of a document's
// content, in document order, each once (ADR-0022, decision 6). Reads any
// JSON, stored or not yet validated, and looks only at the two node types, so
// an `attachmentId` key somewhere else (a code block's text, a mark) counts for
// nothing. Walks with an explicit stack: a stored version may be deep.
const getDocumentAttachmentIds = (content: unknown): string[] => {
  const found = new Set<string>();
  const stack: unknown[] = [content];

  while (stack.length > 0) {
    const node = stack.pop();

    if (Array.isArray(node)) {
      // Reversed, so the pop order is the document order.
      for (let index = node.length - 1; index >= 0; index -= 1) {
        stack.push(node[index]);
      }

      continue;
    }

    if (!isRecord(node)) continue;

    if (
      typeof node["type"] === "string" &&
      ATTACHMENT_NODE_TYPES.has(node["type"])
    ) {
      const attrs = node["attrs"];

      if (isRecord(attrs) && typeof attrs["attachmentId"] === "string") {
        found.add(attrs["attachmentId"]);
      }
    }

    stack.push(node["content"]);
  }

  return [...found];
};

export { getDocumentAttachmentIds };
