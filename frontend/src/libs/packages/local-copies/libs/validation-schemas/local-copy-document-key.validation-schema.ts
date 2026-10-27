import { z } from "zod";

// A stored document (`document:<id>`) or a new one's draft (`draft:<id>`).
const localCopyDocumentKeyValidationSchema = z.templateLiteral([
  z.enum(["document", "draft"]),
  ":",
  z.string().min(1),
]);

export { localCopyDocumentKeyValidationSchema };
