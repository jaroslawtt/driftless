import { type DocumentsQuery } from "../types/types";

// Whether the list on screen is narrowed: a filter of the Filter panel or a
// search. The order alone narrows nothing.
const hasDocumentsFilters = ({
  edited,
  title,
  owner,
  q,
}: DocumentsQuery): boolean => {
  return [edited, title, owner, q].some((value) => value !== undefined);
};

// The same list without its filters and search, in the same order: what
// "Clear filters" leads to (ADR-0012, decision 8).
const removeDocumentsFilters = ({ sort }: DocumentsQuery): DocumentsQuery => {
  return sort === undefined ? {} : { sort };
};

export { hasDocumentsFilters, removeDocumentsFilters };
