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

type ListPage = Pick<DocumentListQueryDto, "page" | "pageSize">;

type ListScope = NonNullable<DocumentListQueryDto["scope"]>;

// The user's own lists: the active documents, the archive and Trash
// (ADR-0011), all checked against the same list schema.
type OwnListScope = Exclude<ListScope, typeof DocumentListScope.SHARED>;

// The owned list leaves `scope` out: the backend reads a missing scope as
// `owned`, so the request is the one it was before sharing existed.
const getListApiPath = (
  { page, pageSize }: ListPage,
  scope: ListScope,
): string => {
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });

  if (scope !== DocumentListScope.OWNED) {
    query.set("scope", scope);
  }

  return `${ApiPath.DOCUMENTS}?${query.toString()}`;
};

// Without a session cookie, or with one the backend rejects,
// requestApiWithSession redirects before this returns. Any other failure —
// backend unreachable, an answer that does not match the schema — throws to
// `app/error.tsx`. A page past the last one is not an error: the backend
// answers it with no items and the real total.
const requestDocumentList = async <TSchema extends z.ZodType>(
  page: ListPage,
  scope: ListScope,
  schema: TSchema,
): Promise<z.output<TSchema>> => {
  const result = await requestApiWithSession(getListApiPath(page, scope), {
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
// `trashed` the documents in Trash, the most recently deleted first. For
// server components only.
const getDocuments = (
  query: ListPage,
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
// the user's role, checked against the shared-list schema. For server
// components only.
const getSharedDocuments = (
  query: ListPage,
): Promise<DocumentSharedListResponseDto> => {
  return requestDocumentList(
    query,
    DocumentListScope.SHARED,
    documentSharedListResponseValidationSchema,
  );
};

export { getDocuments, getSharedDocuments };
