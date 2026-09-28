import { DocumentListScope } from "@shared/index";
import { type DocumentsTab, type DocumentsView } from "../types/types";
import { AppRoute } from "~/libs/enums/enums";

type Options = {
  tab: DocumentsTab;
  view?: DocumentsView;
  page?: number;
};

// A URL of the Documents screen, its parameters in the order `tab`, `view`,
// `page`: `/`, `/?tab=shared`, `/?view=table&page=2`,
// `/?tab=shared&view=table&page=2`. The user's own documents and the first
// page are defaults and left out; `view` is left out only when not given,
// so the view switch can still name the card view.
const getDocumentsPath = ({ tab, view, page = 1 }: Options): string => {
  const query = new URLSearchParams();

  if (tab !== DocumentListScope.OWNED) {
    query.set("tab", tab);
  }

  if (view !== undefined) {
    query.set("view", view);
  }

  if (page > 1) {
    query.set("page", String(page));
  }

  const search = query.toString();

  return search === "" ? AppRoute.ROOT : `${AppRoute.ROOT}?${search}`;
};

export { getDocumentsPath };
