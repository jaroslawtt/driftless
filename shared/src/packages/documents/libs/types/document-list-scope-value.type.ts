import { type DocumentListScope } from "../enums/enums";

// `owned` | `shared` | `archived` | `trashed`: which documents GET
// /documents lists.
type DocumentListScopeValue =
  (typeof DocumentListScope)[keyof typeof DocumentListScope];

export { type DocumentListScopeValue };
