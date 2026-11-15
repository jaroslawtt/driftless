import {
  DocumentListScope,
  DocumentListSort,
  getDefaultDocumentListSort,
} from "@shared/index";
import {
  type DocumentsQuery,
  type DocumentsTab,
  type DocumentsView,
} from "../types/types";
import { AppRoute } from "~/libs/enums/enums";

type Options = {
  tab: DocumentsTab;
  view?: DocumentsView;
  // The filters, the order and the search (ADR-0012, decision 5).
  query?: DocumentsQuery;
  page?: number;
};

const setText = (
  search: URLSearchParams,
  key: string,
  value: string | undefined,
): void => {
  const text = value?.trim() ?? "";

  if (text !== "") {
    search.set(key, text);
  }
};

// A URL of the Documents screen, its parameters in the order `tab`, `view`,
// `space`, `folder`, `q`, `edited`, `title`, `sort`, `page` (the place of
// ADR-0020 comes before the filters, and only on "All documents"): `/`,
// `/?space=<id>&folder=<id>`, `/?tab=archived`,
// `/?view=table&page=2`, `/?tab=archived&view=table&title=plan&page=2`.
// Defaults are left out — the user's own documents, the first page, empty
// or blank text, the tab's default order — and text is trimmed; `view` is
// left out only when not given, so the view switch can still name the card
// view.
const getDocumentsPath = ({
  tab,
  view,
  query = {},
  page = 1,
}: Options): string => {
  const search = new URLSearchParams();

  if (tab !== DocumentListScope.ALL) {
    search.set("tab", tab);
  }

  if (view !== undefined) {
    search.set("view", view);
  }

  // A place exists on "All documents" only; a folder is named with its space.
  if (tab === DocumentListScope.ALL && query.space !== undefined) {
    search.set("space", query.space);

    if (query.folder !== undefined) {
      search.set("folder", query.folder);
    }
  }

  setText(search, "q", query.q);

  if (query.edited !== undefined) {
    search.set("edited", query.edited);
  }

  setText(search, "title", query.title);

  // The default order is relevance with a search, else the tab's; an
  // explicit `relevance-desc` without a search is no order and is dropped.
  const hasQuery = (query.q?.trim() ?? "") !== "";

  if (
    query.sort !== undefined &&
    query.sort !== getDefaultDocumentListSort(tab, hasQuery) &&
    (hasQuery || query.sort !== DocumentListSort.RELEVANCE_DESC)
  ) {
    search.set("sort", query.sort);
  }

  if (page > 1) {
    search.set("page", String(page));
  }

  const searchString = search.toString();

  return searchString === ""
    ? AppRoute.ROOT
    : `${AppRoute.ROOT}?${searchString}`;
};

export { getDocumentsPath };
