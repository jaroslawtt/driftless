import { type DocumentEditedWithin } from "../enums/enums";

// `today` | `7d` | `30d`: the `edited` filter of GET /documents.
type DocumentEditedWithinValue =
  (typeof DocumentEditedWithin)[keyof typeof DocumentEditedWithin];

export { type DocumentEditedWithinValue };
