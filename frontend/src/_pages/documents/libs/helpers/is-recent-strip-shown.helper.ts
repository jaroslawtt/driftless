import { DocumentListScope } from "@shared/index";
import { DOCUMENTS_RECENT_COUNT } from "../constants/constants";
import { type DocumentsQuery, type DocumentsTab } from "../types/types";
import { hasDocumentsFilters } from "./documents-query-filters.helper";

type Options = {
  tab: DocumentsTab;
  query: DocumentsQuery;
  total: number;
};

// Whether the card view draws the Recent strip above its groups (ADR-0015,
// decision 3): on "All documents" only, in the default order (the query
// holds no `sort`: the default one is left out of it), with no filter and no
// search, and when the list holds more documents than the strip shows. With
// a filter, a search or another order its documents would not be the recent
// ones; with six or fewer it would repeat the first group whole.
const isRecentStripShown = ({ tab, query, total }: Options): boolean => {
  return (
    tab === DocumentListScope.ALL &&
    // A space or a folder is a narrower list, not the recent documents.
    query.space === undefined &&
    query.sort === undefined &&
    !hasDocumentsFilters(query) &&
    total > DOCUMENTS_RECENT_COUNT
  );
};

export { isRecentStripShown };
