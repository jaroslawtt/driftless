import {
  ApiPath,
  type DocumentListQueryDto,
  type DocumentListResponseDto,
  documentListResponseValidationSchema,
} from "@shared/index";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const getListApiPath = ({ page, pageSize }: DocumentListQueryDto): string => {
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });

  return `${ApiPath.DOCUMENTS}?${query.toString()}`;
};

// One page of the signed-in user's documents, from GET /documents, the most
// recently edited first, with how many they have in all. For server
// components only. Without a session cookie, or with one the backend
// rejects, requestApiWithSession redirects before this returns. Any other
// failure — backend unreachable, an answer that does not match the shared
// schema — throws to `app/error.tsx`. A page past the last one is not an
// error: the backend answers it with no items and the real total.
const getDocuments = async (
  query: DocumentListQueryDto,
): Promise<DocumentListResponseDto> => {
  const result = await requestApiWithSession(getListApiPath(query), {
    method: "GET",
  });

  if (result.status === "error") {
    throw new Error(result.message);
  }

  const response = documentListResponseValidationSchema.safeParse(result.data);

  if (!response.success) {
    throw new Error(GENERIC_ERROR_MESSAGE);
  }

  return response.data;
};

export { getDocuments };
