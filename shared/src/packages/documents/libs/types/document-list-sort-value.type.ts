import { type DocumentListSort } from "../enums/enums";

// One of the nine orders of GET /documents, such as `edited-desc`.
type DocumentListSortValue =
  (typeof DocumentListSort)[keyof typeof DocumentListSort];

export { type DocumentListSortValue };
