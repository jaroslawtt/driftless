import { type DocumentRole } from "../enums/enums";

// `viewer` | `editor`: a member's role, the role a share link grants.
type DocumentRoleValue = (typeof DocumentRole)[keyof typeof DocumentRole];

export { type DocumentRoleValue };
