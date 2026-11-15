import {
  DocumentListScope,
  documentListQueryValidationSchema,
  getDefaultDocumentListSort,
} from "@shared/index";
import { type DocumentsQuery, type DocumentsTab } from "../types/types";

type SearchParameters = Record<string, string | string[] | undefined>;

// One parameter, checked by the schema of GET /documents together with the
// tab as its `scope`, so the rules between keys are the backend's own:
// `sort=deleted-*` only on Trash. A repeated key arrives as an array and is
// no value; `sort=relevance-desc` is read with the `q` of the URL (it
// is absent without one). `owner` is never read: no tab filters by owner (ADR-0013,
// decision 6), and an old "Shared with me" URL drops it.
const readParameter = <TKey extends keyof DocumentsQuery>(
  key: TKey,
  value: string | string[] | undefined,
  tab: DocumentsTab,
  q?: string,
  space?: string,
): DocumentsQuery[TKey] => {
  if (typeof value !== "string") {
    return undefined;
  }

  const result = documentListQueryValidationSchema.safeParse({
    scope: tab,
    // `sort=relevance-desc` is valid only beside a `q`.
    ...(q === undefined ? {} : { q }),
    // A folder is valid only beside its space.
    ...(space === undefined ? {} : { space }),
    [key]: value,
  });

  return result.success ? result.data[key] : undefined;
};

// Reads the filters, the order and the search of the Documents screen from
// its search parameters (ADR-0012, decision 5). Each key on its own: an
// invalid, empty, repeated or misplaced one is absent and the others stay,
// as an unknown `tab` is the user's own documents. Text comes back trimmed;
// the default order (relevance with a `q`, else the tab's) is absent too, so `sort` is set only for another
// order. Whatever this returns, GET /documents accepts.
const getDocumentsQuery = (
  searchParameters: SearchParameters,
  tab: DocumentsTab,
): DocumentsQuery => {
  const edited = readParameter("edited", searchParameters["edited"], tab);
  const title = readParameter("title", searchParameters["title"], tab);
  const q = readParameter("q", searchParameters["q"], tab);
  const sort = readParameter("sort", searchParameters["sort"], tab, q);
  // The place (ADR-0020, decision 3) exists on "All documents" only; the
  // folder is read only with a space, and a space that is no UUID drops both.
  const space =
    tab === DocumentListScope.ALL
      ? readParameter("space", searchParameters["space"], tab)
      : undefined;
  const folder =
    space === undefined
      ? undefined
      : readParameter(
          "folder",
          searchParameters["folder"],
          tab,
          undefined,
          space,
        );

  return {
    ...(space === undefined ? {} : { space }),
    ...(folder === undefined ? {} : { folder }),
    ...(edited === undefined ? {} : { edited }),
    ...(title === undefined ? {} : { title }),
    ...(q === undefined ? {} : { q }),
    ...(sort === undefined ||
    sort === getDefaultDocumentListSort(tab, q !== undefined)
      ? {}
      : { sort }),
  };
};

export { getDocumentsQuery };
