import { z } from "zod";
import { localCopyDocumentKeyValidationSchema } from "./local-copy-document-key.validation-schema";

// The head of a record in the copies store, as read back: IndexedDB is a
// boundary like any other (another version of the app, an extension or
// the user may have written it), so a head off this shape is no record.
// Yjs client ids are unsigned 32-bit integers.
const localCopyHeadValidationSchema = z.object({
  userId: z.string().min(1),
  documentKey: localCopyDocumentKeyValidationSchema,
  pageId: z.string().min(1),
  knownClientIds: z.array(z.int().nonnegative()),
  // Grows with every write of the record: a page deletes a record it read
  // only while this is what it read (another live tab may write to it).
  revision: z.number().int().nonnegative(),
  schemaVersion: z.string().min(1),
  updatedAt: z.number().int().nonnegative(),
  // The sequence number the next entry takes, and how many the record has.
  nextSequence: z.int().positive(),
  entries: z.int().positive(),
});

export { localCopyHeadValidationSchema };
