import { type DocumentAccessValue } from "@shared/index";
import { type documentModel } from "../../../documents/document.model";
type LockedDocument = Pick<
  typeof documentModel.$inferSelect,
  | "id"
  | "ownerId"
  | "content"
  | "generation"
  | "lastHistorySequence"
  | "version"
  | "archivedAt"
  | "trashedAt"
> & {
  access: DocumentAccessValue;
  historyFloor: number;
  membershipCreatedAt: string | null;
};
export { type LockedDocument };
