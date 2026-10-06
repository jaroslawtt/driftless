import { z } from "zod";

// The document schema version the client's editor was built with
// (getDocumentSchemaVersion). Any printable ASCII up to 128 characters: a
// client whose hash differs still gets a ticket, and the upgrade then
// closes with SCHEMA_MISMATCH, which the client can tell apart from a
// refusal (ADR-0010, decision 9).
const SCHEMA_VERSION_PATTERN = /^[\x21-\x7e]{1,128}$/;

const collaborationTicketRequestValidationSchema = z.strictObject({
  schemaVersion: z.string().regex(SCHEMA_VERSION_PATTERN),
});

export { collaborationTicketRequestValidationSchema };
