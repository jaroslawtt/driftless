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
  // The generation of the document the record's Y.Doc belonged to when the
  // record was made (ADR-0017, decision 6; ticket version-history/06). A
  // restore replaces the document by a new generation, and a record of
  // another one must never be sent to the room: the page holds it for
  // Save as a copy or Discard. Absent on a record made before the page knew
  // its generation (every record before restore existed, and one made
  // before the first ticket): it is applied as before.
  generation: z.guid().optional(),
  updatedAt: z.number().int().nonnegative(),
  // The sequence number the next entry takes, and how many the record has.
  nextSequence: z.int().positive(),
  entries: z.int().positive(),
  // Only on a new document's draft (`draft:<id>`; ADR-0014, decision 5):
  // the key its next POST /documents carries, which changes after a 200
  // found it taken; whether a create of it may have reached the backend,
  // true from before its first POST until the record moves under
  // `document:<id>`; and the client id of the draft's blank title and
  // paragraph, which a room built from this draft holds.
  draft: z
    .object({
      draftKey: z.uuid(),
      hasUncertainCreate: z.boolean(),
      draftClientId: z.int().nonnegative(),
      // True while the draft waits for the network to be created (ADR-0023,
      // decision 9; ticket offline-first/06). Absent means false, so a record
      // made before it reads as before.
      pendingCreate: z.boolean().optional(),
      // The space (and folder) the draft is created in (ADR-0020), from its
      // address: the Offline screen's tile links the draft back with it.
      // Absent on a draft of no place and on a record made before it.
      place: z
        .object({ spaceId: z.uuid(), folderId: z.uuid().nullable() })
        .optional(),
    })
    .optional(),
});

export { localCopyHeadValidationSchema };
