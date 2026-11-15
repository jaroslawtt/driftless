import {
  type DocumentsQuery,
  type DocumentsTab,
  type DocumentsView,
} from "../types/types";
import { getDocumentsPath } from "./get-documents-path.helper";

type Options = {
  tab: DocumentsTab;
  view: DocumentsView;
  query: DocumentsQuery;
};

type SearchParameter = {
  name: string;
  value: string;
};

// The parameters the URL names before `q` (getDocumentsPath).
const KEYS_BEFORE_SEARCH = new Set(["tab", "view", "space", "folder"]);

// What the sidebar search sends from the Documents screen (ADR-0012,
// decision 6): the URL of the list on screen without its page — the tab,
// the table view, the filters and the order —, with `q`, the field, in
// its place. A new search keeps them and starts on the first page; the
// card view, the default, is left out as the screen's own links leave it.
const getDocumentsSearchParameters = ({
  tab,
  view,
  query,
}: Options): SearchParameter[] => {
  const { q = "", ...filters } = query;
  const path = getDocumentsPath({
    tab,
    ...(view === "table" ? { view } : {}),
    query: filters,
  });
  const parameters = [...new URL(path, "http://localhost").searchParams].map(
    ([name, value]) => ({ name, value }),
  );
  const fieldIndex = parameters.filter(({ name }) =>
    KEYS_BEFORE_SEARCH.has(name),
  ).length;

  return [
    ...parameters.slice(0, fieldIndex),
    { name: "q", value: q },
    ...parameters.slice(fieldIndex),
  ];
};

export { getDocumentsSearchParameters };
