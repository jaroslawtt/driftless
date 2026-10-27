import { z } from "zod";
import { isBytes } from "../helpers/helpers";
import { localCopyDocumentKeyValidationSchema } from "./local-copy-document-key.validation-schema";

// One entry of the updates store, as read back: a Yjs update of one record,
// the first of which (the lowest sequence) is its base.
const localCopyEntryValidationSchema = z.object({
  userId: z.string().min(1),
  documentKey: localCopyDocumentKeyValidationSchema,
  pageId: z.string().min(1),
  sequence: z.int().nonnegative(),
  update: z.custom<Uint8Array>(isBytes),
});

export { localCopyEntryValidationSchema };
