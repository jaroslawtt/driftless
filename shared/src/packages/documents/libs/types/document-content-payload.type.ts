import { type z } from "zod";
import { type documentContent } from "../validation-schemas/document-content.validation-schema";

// Content as a request brings it, once documentContent has accepted it:
// links may still carry any href and Tiptap's other link attributes.
type DocumentContentPayload = z.infer<typeof documentContent>;

export { type DocumentContentPayload };
