import { z } from "zod";

// The document schema version the client's editor was built with
// (getDocumentSchemaVersion). Any printable ASCII up to 128 characters: a
// client whose hash differs still gets a ticket, and the upgrade then
// closes with SCHEMA_MISMATCH, which the client can tell apart from a
// refusal (ADR-0010, decision 9).
const SCHEMA_VERSION_PATTERN = /^[\x21-\x7e]{1,128}$/;

const collaborationTicketRequestValidationSchema = z.strictObject({
  schemaVersion: z.string().regex(SCHEMA_VERSION_PATTERN),
  // ADR-0017, decision 6. Absent from a client built before the
  // generation-aware protocol: a server in strict mode refuses it with
  // CLIENT_UPDATE_REQUIRED, a transitional one admits it.
  protocolVersion: z.number().int().positive().optional(),
  // The generation of the document the client's Y.Doc belongs to (from its
  // bootstrap). A ticket is refused when the document is already in
  // another one: the client must not send that Y.Doc to the new generation.
  expectedGeneration: z.guid().optional(),
});

export { collaborationTicketRequestValidationSchema };
