import { z } from "zod";
import { documentBulkValidationSchema } from "../../../documents/documents";

const lowercasedUuid = z.uuid().transform((id) => id.toLowerCase());

// POST /documents/move (ADR-0020, decisions 3 and 6): the ids follow the
// bulk rules of the lifecycle routes; `spaceId` null takes the documents out
// of every space, `folderId` null puts them in the space's root, and a
// `folderId` needs a `spaceId` (a folder lives in one space). `folderId` may
// be left out, as null.
const documentMove = z
  .strictObject({
    ids: documentBulkValidationSchema.shape.ids,
    spaceId: lowercasedUuid.nullable(),
    folderId: lowercasedUuid.nullable().default(null),
  })
  .refine(({ folderId, spaceId }) => folderId === null || spaceId !== null, {
    message: "folderId requires spaceId",
    path: ["folderId"],
  });

export { documentMove };
