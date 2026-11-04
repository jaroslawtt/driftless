import { DocumentAccess, type DocumentAccessValue } from "@shared/index";
import { DOCUMENT_ROLE_LABELS } from "./document-role-labels.constant";
import { type IconName } from "~/libs/components/components";

// The "Access" column's values (ADR-0015, decision 5): what the user may do
// with a document, as the table writes it. The roles read as the lists of
// shared documents do; the owner is the user's own document.
const DOCUMENT_ACCESS_LABELS = {
  [DocumentAccess.OWNER]: "Owner",
  [DocumentAccess.EDITOR]: DOCUMENT_ROLE_LABELS.editor,
  [DocumentAccess.VIEWER]: DOCUMENT_ROLE_LABELS.viewer,
} as const satisfies Record<DocumentAccessValue, string>;

const DOCUMENT_ACCESS_ICONS = {
  [DocumentAccess.OWNER]: "crown",
  [DocumentAccess.EDITOR]: "pencil",
  [DocumentAccess.VIEWER]: "eye",
} as const satisfies Record<DocumentAccessValue, IconName>;

export { DOCUMENT_ACCESS_ICONS, DOCUMENT_ACCESS_LABELS };
