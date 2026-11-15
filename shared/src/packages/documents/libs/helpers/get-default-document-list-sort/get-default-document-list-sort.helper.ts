import { DocumentListScope, DocumentListSort } from "../../enums/enums";
import {
  type DocumentListScopeValue,
  type DocumentListSortValue,
} from "../../types/types";

// The order of a list whose query names no `sort` (ADR-0012, decision 3;
// ADR-0018, decision 5): with a search `q`, by relevance on every tab;
// else Trash by when each document went there, every other list by the
// last edit. A missing scope is `all`.
const getDefaultDocumentListSort = (
  scope: DocumentListScopeValue | undefined,
  hasQuery = false,
): DocumentListSortValue => {
  if (hasQuery) {
    return DocumentListSort.RELEVANCE_DESC;
  }

  return scope === DocumentListScope.TRASHED
    ? DocumentListSort.DELETED_DESC
    : DocumentListSort.EDITED_DESC;
};

export { getDefaultDocumentListSort };
