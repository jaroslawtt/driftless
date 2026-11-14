import { z } from "zod";
import { DocumentVersionKind } from "../constants/constants";
const documentVersionMetadataValidationSchema = z.strictObject({
  id: z.guid(),
  documentId: z.guid(),
  historySequence: z.number().int().positive().safe(),
  createdAt: z.iso.datetime(),
  schemaVersion: z.string().min(1),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
  contentBytes: z.number().int().positive(),
  kind: z.enum(DocumentVersionKind),
  name: z.string().nullable(),
  checkpointCreatorId: z.guid().nullable(),
  sourceGeneration: z.guid(),
});
export { documentVersionMetadataValidationSchema };
