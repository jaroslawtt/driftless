import { type DocumentListScope } from "../enums/enums";

// `all` | `archived` | `trashed`: which documents GET
// /documents lists.
type DocumentListScopeValue =
  (typeof DocumentListScope)[keyof typeof DocumentListScope];

export { type DocumentListScopeValue };
