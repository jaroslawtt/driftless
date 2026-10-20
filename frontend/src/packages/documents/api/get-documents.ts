import {
  ApiPath,
  type DocumentListQueryDto,
  type DocumentListResponseDto,
  documentListResponseValidationSchema,
  DocumentListScope,
  type DocumentSharedListResponseDto,
  documentSharedListResponseValidationSchema,
} from "@shared/index";
import { type z } from "zod";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// A page and, optionally, the filters, order and search of ADR-0012.
type ListQuery = Pick<
  DocumentListQueryDto,
  "edited" | "owner" | "page" | "pageSize" | "q" | "sort" | "title"
>;

// The user's own lists have no `owner` filter: only a shared document has
// an owner other than the user, and the backend refuses it elsewhere.
type OwnListQuery = Omit<ListQuery, "owner">;

// The optional parameters, in the order they follow `scope`.
const FILTER_KEYS = [
  "q",
  "edited",
  "title",
  "owner",
  "sort",
] as const satisfies readonly (keyof ListQuery)[];

type ListScope = NonNullable<DocumentListQueryDto["scope"]>;

// The user's own lists: the active documents, the archive and Trash
// (ADR-0011), all checked against the same list schema.
type OwnListScope = Exclude<ListScope, typeof DocumentListScope.SHARED>;

// The owned list leaves `scope` out: the backend reads a missing scope as
// `owned`, so the request is the one it was before sharing existed. A
// filter or order not given is left out too.
const getListApiPath = (listQuery: ListQuery, scope: ListScope): string => {
  const query = new URLSearchParams({
    page: String(listQuery.page),
    pageSize: String(listQuery.pageSize),
  });

  if (scope !== DocumentListScope.OWNED) {
    query.set("scope", scope);
  }

  for (const key of FILTER_KEYS) {
    const value = listQuery[key];

    if (value !== undefined) {
      query.set(key, value);
    }
  }

  return `${ApiPath.DOCUMENTS}?${query.toString()}`;
};

// Without a session cookie, or with one the backend rejects,
// requestApiWithSession redirects before this returns. Any other failure —
// backend unreachable, an answer that does not match the schema — throws to
// `app/error.tsx`. A page past the last one is not an error: the backend
// answers it with no items and the real total.
const requestDocumentList = async <TSchema extends z.ZodType>(
  query: ListQuery,
  scope: ListScope,
  schema: TSchema,
): Promise<z.output<TSchema>> => {
  const result = await requestApiWithSession(getListApiPath(query, scope), {
    method: "GET",
  });

  if (result.status === "error") {
    throw new Error(result.message);
  }

  const response = schema.safeParse(result.data);

  if (!response.success) {
    throw new Error(GENERIC_ERROR_MESSAGE);
  }

  return response.data;
};

// One page of the signed-in user's documents, from GET /documents, with how
// many the list holds in all: the active ones by default, the most recently
// edited first; with `archived` the archive, in the same order; with
// `trashed` the documents in Trash, the most recently deleted first; the
// query's filters and `sort` narrow and reorder it (ADR-0012). For server
// components only.
const getDocuments = (
  query: OwnListQuery,
  scope: OwnListScope = DocumentListScope.OWNED,
): Promise<DocumentListResponseDto> => {
  return requestDocumentList(
    query,
    scope,
    documentListResponseValidationSchema,
  );
};

// The same page of the documents shared with the user, from
// GET /documents?scope=shared (ADR-0008): each with its owner's email and
// the user's role, checked against the shared-list schema; `owner` filters
// by the owner's email. For server components only.
const getSharedDocuments = (
  query: ListQuery,
): Promise<DocumentSharedListResponseDto> => {
  return requestDocumentList(
    query,
    DocumentListScope.SHARED,
    documentSharedListResponseValidationSchema,
  );
};

export { getDocuments, getSharedDocuments };
