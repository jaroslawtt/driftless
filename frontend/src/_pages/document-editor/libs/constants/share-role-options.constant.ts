import { DocumentRole } from "@shared/index";

// The roles the Share dialog offers, for the link and for each member, with
// the names a shared row of All documents shows in its SharedByLabel
// (ADR-0008, ADR-0013): a viewer reads, an editor reads and saves.
const SHARE_ROLE_OPTIONS = [
  { value: DocumentRole.VIEWER, label: "Can view" },
  { value: DocumentRole.EDITOR, label: "Can edit" },
] as const;

export { SHARE_ROLE_OPTIONS };
