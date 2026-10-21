import { DocumentEditedWithin } from "@shared/index";

// The radio of "Any time", which is no `edited` filter: the radio group
// needs a value for it.
const DOCUMENTS_EDITED_ANY_TIME = "any";

// The periods of the Filter panel's "Edited" (ADR-0012, decisions 1 and 8),
// in the order the panel lists them. Days are UTC calendar days, as the
// "Edited … ago" labels count them; on Trash too it is the last edit, not
// the move to Trash.
const DOCUMENTS_EDITED_OPTIONS = [
  { value: DOCUMENTS_EDITED_ANY_TIME, label: "Any time" },
  { value: DocumentEditedWithin.TODAY, label: "Today" },
  { value: DocumentEditedWithin.LAST_7_DAYS, label: "Last 7 days" },
  { value: DocumentEditedWithin.LAST_30_DAYS, label: "Last 30 days" },
] as const;

export { DOCUMENTS_EDITED_ANY_TIME, DOCUMENTS_EDITED_OPTIONS };
