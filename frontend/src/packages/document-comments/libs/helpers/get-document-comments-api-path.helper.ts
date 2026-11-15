import { ApiPath, type DocumentCommentsApiPath } from "@shared/index";

type CommentsPath =
  (typeof DocumentCommentsApiPath)[keyof typeof DocumentCommentsApiPath];

type Ids = { threadId?: string; commentId?: string };

// The backend path of a comment route with the ids filled in. They come from
// the browser, so each is encoded: it stays one path segment.
const getDocumentCommentsApiPath = (
  path: CommentsPath,
  documentId: string,
  { threadId = "", commentId = "" }: Ids = {},
): string => {
  return `${ApiPath.DOCUMENTS}${path
    .replace(":id", encodeURIComponent(documentId))
    .replace(":threadId", encodeURIComponent(threadId))
    .replace(":commentId", encodeURIComponent(commentId))}`;
};

export { getDocumentCommentsApiPath };
