import { type DocumentAccess } from "../enums/enums";

// `owner` | `editor` | `viewer`: what the caller may do with a document.
type DocumentAccessValue = (typeof DocumentAccess)[keyof typeof DocumentAccess];

export { type DocumentAccessValue };
