import {
  type DocumentResponseDto,
  documentResponseValidationSchema,
} from "@shared/index";
import { cache } from "react";
import { getDocumentApiPath } from "../libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const HTTP_NOT_FOUND = 404;

// One document of the signed-in user, from GET /documents/:id. For server
// components only. null when the backend answers 404: the id is malformed,
// missing or someone else's, which it does not tell apart (ADR-0007,
// decision 6), and the page answers with its own 404. Without a session
// cookie, or with one the backend rejects, requestApiWithSession redirects
// before this returns. Any other failure — backend unreachable, an answer
// that does not match the shared schema — throws to `app/error.tsx`.
// cache() dedupes the call within one request: the page and its metadata
// both read the document.
const getDocument = cache(
  async (id: string): Promise<DocumentResponseDto | null> => {
    const result = await requestApiWithSession(getDocumentApiPath(id), {
      method: "GET",
    });

    if (result.status === "error") {
      if (result.statusCode === HTTP_NOT_FOUND) {
        return null;
      }

      throw new Error(result.message);
    }

    const response = documentResponseValidationSchema.safeParse(result.data);

    if (!response.success) {
      throw new Error(GENERIC_ERROR_MESSAGE);
    }

    return response.data;
  },
);

export { getDocument };
