const ATTACHMENT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The content schema's attachment id: a UUID in lower case. Pasted HTML that
// names anything else makes no node.
const isAttachmentId = (value: unknown): value is string => {
  return typeof value === "string" && ATTACHMENT_ID.test(value);
};

export { isAttachmentId };
