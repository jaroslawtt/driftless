import { ApiPath, type DocumentsApiPath } from "@shared/index";
import { type ValueOf } from "~/libs/types/types";

type SharingApiPath = Exclude<
  ValueOf<typeof DocumentsApiPath>,
  typeof DocumentsApiPath.$ID | typeof DocumentsApiPath.ROOT
>;

// The backend path of one of the owner's sharing routes (ADR-0008), with
// the document's id and, for a member route, the member's user id filled
// in. Both come from the browser, so both are encoded: each stays one path
// segment and can never point at another route.
const getDocumentSharingApiPath = (
  path: SharingApiPath,
  id: string,
  userId = "",
): string => {
  return `${ApiPath.DOCUMENTS}${path
    .replace(":id", encodeURIComponent(id))
    .replace(":userId", encodeURIComponent(userId))}`;
};

export { getDocumentSharingApiPath };
