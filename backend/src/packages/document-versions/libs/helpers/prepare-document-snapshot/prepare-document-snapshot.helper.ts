import {
  documentContentValidationSchema,
  getDocumentSchemaVersion,
  sanitizeDocumentContent,
} from "@shared/index";
import { DocumentVersionError } from "../../exceptions/exceptions";
import {
  canonicalJson,
  CanonicalJsonError,
  hashCanonicalJson,
} from "~/libs/helpers/helpers";

const toCanonical = (value: unknown): string => {
  try {
    return canonicalJson(value);
  } catch (error: unknown) {
    if (error instanceof CanonicalJsonError) {
      throw new DocumentVersionError("invalid-snapshot");
    }

    throw error;
  }
};
const prepareDocumentSnapshot = (value: unknown) => {
  const parsed = documentContentValidationSchema.safeParse(value);
  if (!parsed.success) throw new DocumentVersionError("invalid-snapshot");
  const content = sanitizeDocumentContent(parsed.data);
  if (!documentContentValidationSchema.safeParse(content).success)
    throw new DocumentVersionError("invalid-snapshot");
  const canonical = toCanonical(content);
  return {
    content,
    contentBytes: Buffer.byteLength(canonical, "utf8"),
    contentHash: hashCanonicalJson(canonical),
    schemaVersion: getDocumentSchemaVersion(),
  };
};
export { prepareDocumentSnapshot };
