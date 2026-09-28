import { DocumentRole, type DocumentRoleValue } from "@shared/index";

// A role as the lists of shared documents name it (ADR-0008): a viewer
// reads, an editor reads and saves.
const DOCUMENT_ROLE_LABELS = {
  [DocumentRole.VIEWER]: "Can view",
  [DocumentRole.EDITOR]: "Can edit",
} as const satisfies Record<DocumentRoleValue, string>;

export { DOCUMENT_ROLE_LABELS };
