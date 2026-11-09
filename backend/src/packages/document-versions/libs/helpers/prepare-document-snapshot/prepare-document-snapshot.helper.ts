import { createHash } from "node:crypto";
import {
  documentContentValidationSchema,
  getDocumentSchemaVersion,
  sanitizeDocumentContent,
} from "@shared/index";
import { DocumentVersionError } from "../../exceptions/exceptions";

// JSON object keys use UTF-16 code-unit ordering; arrays retain their order.
// Only schema-validated JSON values enter this function.
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => JSON.stringify(key) + ":" + canonicalJson(item))
        .join(",") +
      "}"
    );
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined)
    throw new DocumentVersionError("invalid-snapshot");
  return serialized;
};
const prepareDocumentSnapshot = (value: unknown) => {
  const parsed = documentContentValidationSchema.safeParse(value);
  if (!parsed.success) throw new DocumentVersionError("invalid-snapshot");
  const content = sanitizeDocumentContent(parsed.data);
  if (!documentContentValidationSchema.safeParse(content).success)
    throw new DocumentVersionError("invalid-snapshot");
  const canonical = canonicalJson(content);
  return {
    content,
    contentBytes: Buffer.byteLength(canonical, "utf8"),
    contentHash: createHash("sha256").update(canonical, "utf8").digest("hex"),
    schemaVersion: getDocumentSchemaVersion(),
  };
};
export { prepareDocumentSnapshot };
