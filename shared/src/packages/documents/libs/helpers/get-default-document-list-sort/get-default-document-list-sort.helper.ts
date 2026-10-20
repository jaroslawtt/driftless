import { DocumentListScope, DocumentListSort } from "../../enums/enums";
import {
  type DocumentListScopeValue,
  type DocumentListSortValue,
} from "../../types/types";

// The order of a list whose query names no `sort` (ADR-0012, decision 3):
// Trash by when each document went there, every other list by the last
// edit. A missing scope is `owned`.
const getDefaultDocumentListSort = (
  scope: DocumentListScopeValue | undefined,
): DocumentListSortValue => {
  return scope === DocumentListScope.TRASHED
    ? DocumentListSort.DELETED_DESC
    : DocumentListSort.EDITED_DESC;
};

export { getDefaultDocumentListSort };
