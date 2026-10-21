import { DocumentListScope, getDefaultDocumentListSort } from "@shared/index";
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

// The text filters in the order the URL names them, after `q`.
const TEXT_KEYS = [
  "title",
  "owner",
] as const satisfies readonly (keyof DocumentsQuery)[];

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
// `q`, `edited`, `title`, `owner`, `sort`, `page`: `/`, `/?tab=shared`,
// `/?view=table&page=2`, `/?tab=shared&view=table&title=plan&page=2`.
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

  if (tab !== DocumentListScope.OWNED) {
    search.set("tab", tab);
  }

  if (view !== undefined) {
    search.set("view", view);
  }

  setText(search, "q", query.q);

  if (query.edited !== undefined) {
    search.set("edited", query.edited);
  }

  for (const key of TEXT_KEYS) {
    setText(search, key, query[key]);
  }

  if (
    query.sort !== undefined &&
    query.sort !== getDefaultDocumentListSort(tab)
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
