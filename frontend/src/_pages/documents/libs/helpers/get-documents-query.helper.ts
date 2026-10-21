import {
  documentListQueryValidationSchema,
  getDefaultDocumentListSort,
} from "@shared/index";
import { type DocumentsQuery, type DocumentsTab } from "../types/types";

type SearchParameters = Record<string, string | string[] | undefined>;

// One parameter, checked by the schema of GET /documents together with the
// tab as its `scope`, so the rules between keys are the backend's own:
// `owner` only on "Shared with me", `sort=deleted-*` only on Trash. A
// repeated key arrives as an array and is no value.
const readParameter = <TKey extends keyof DocumentsQuery>(
  key: TKey,
  value: string | string[] | undefined,
  tab: DocumentsTab,
): DocumentsQuery[TKey] => {
  if (typeof value !== "string") {
    return undefined;
  }

  const result = documentListQueryValidationSchema.safeParse({
    scope: tab,
    [key]: value,
  });

  return result.success ? result.data[key] : undefined;
};

// Reads the filters, the order and the search of the Documents screen from
// its search parameters (ADR-0012, decision 5). Each key on its own: an
// invalid, empty, repeated or misplaced one is absent and the others stay,
// as an unknown `tab` is the user's own documents. Text comes back trimmed;
// the tab's default order is absent too, so `sort` is set only for another
// order. Whatever this returns, GET /documents accepts.
const getDocumentsQuery = (
  searchParameters: SearchParameters,
  tab: DocumentsTab,
): DocumentsQuery => {
  const edited = readParameter("edited", searchParameters["edited"], tab);
  const title = readParameter("title", searchParameters["title"], tab);
  const owner = readParameter("owner", searchParameters["owner"], tab);
  const q = readParameter("q", searchParameters["q"], tab);
  const sort = readParameter("sort", searchParameters["sort"], tab);

  return {
    ...(edited === undefined ? {} : { edited }),
    ...(title === undefined ? {} : { title }),
    ...(owner === undefined ? {} : { owner }),
    ...(q === undefined ? {} : { q }),
    ...(sort === undefined || sort === getDefaultDocumentListSort(tab)
      ? {}
      : { sort }),
  };
};

export { getDocumentsQuery };
