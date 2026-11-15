import {
  DocumentListSort,
  type DocumentListSortValue,
  getDefaultDocumentListSort,
} from "@shared/index";
import { DOCUMENTS_SORT_KEYS, DOCUMENTS_SORTS } from "../constants/constants";
import {
  type DocumentsQuery,
  type DocumentsSortDirection,
  type DocumentsSortKey,
  type DocumentsTab,
  type DocumentsView,
} from "../types/types";
import { getDocumentsPath } from "./get-documents-path.helper";

// The order of the list on screen: the URL's `sort`, else the tab's
// default, which is relevance while a `q` is set (getDocumentsQuery leaves
// the default out).
const getDocumentsSort = (
  tab: DocumentsTab,
  { sort, q }: DocumentsQuery,
): DocumentListSortValue => {
  return sort ?? getDefaultDocumentListSort(tab, q !== undefined);
};

const getDocumentsSortValue = (
  key: DocumentsSortKey,
  direction: DocumentsSortDirection,
): DocumentListSortValue => {
  // Not every key-direction pair is an order (`relevance-asc` is not): the
  // pair is looked up among the orders, the default one when there is none.
  return (
    Object.values(DocumentListSort).find(
      (sort) => sort === `${key}-${direction}`,
    ) ?? DocumentListSort.EDITED_DESC
  );
};

// The order a column heading picks: the other direction when the list is
// already ordered by that key, else the key's default direction ("Name"
// A–Z, the dates newest first), whatever the current one (the ticket's
// «Решения»). The sort menu picks only another key, so it always gets the
// default direction.
const getDocumentsKeySort = (
  key: DocumentsSortKey,
  current: DocumentListSortValue,
): DocumentListSortValue => {
  const { key: currentKey, direction } = DOCUMENTS_SORTS[current];

  if (key === currentKey) {
    return getDocumentsSortValue(key, direction === "asc" ? "desc" : "asc");
  }

  const [{ direction: defaultDirection }] = DOCUMENTS_SORT_KEYS[key].directions;

  return getDocumentsSortValue(key, defaultDirection);
};

// The URL of the same list in another order: the same tab, view, filters
// and search, the first page (ADR-0012, decision 5), the tab's default
// order left out.
const getDocumentsSortPath = ({
  tab,
  view,
  query,
  sort,
}: {
  tab: DocumentsTab;
  view: DocumentsView;
  query: DocumentsQuery;
  sort: DocumentListSortValue;
}): string => {
  return getDocumentsPath({
    tab,
    ...(view === "table" ? { view } : {}),
    query: { ...query, sort },
  });
};

export {
  getDocumentsKeySort,
  getDocumentsSort,
  getDocumentsSortPath,
  getDocumentsSortValue,
};
