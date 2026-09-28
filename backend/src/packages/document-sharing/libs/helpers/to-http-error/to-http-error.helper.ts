import { DocumentErrorMessage } from "@shared/index";
import {
  DocumentMemberNotFoundError,
  ShareLinkNotFoundError,
} from "../../exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
} from "~/packages/documents/libs/exceptions/exceptions";

// The sharing service's domain errors as the answers ADR-0008 fixes (its
// decision 5): no access is the documents API's one 404, a member on an
// owner-only route a 403, an unknown token or member their own 404. Any
// other error passes through to the server application's 500.
const toHttpError = (error: unknown): unknown => {
  if (error instanceof DocumentNotFoundError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  if (error instanceof DocumentForbiddenError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.FORBIDDEN,
      status: HttpCode.FORBIDDEN,
    });
  }

  if (error instanceof ShareLinkNotFoundError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.SHARE_LINK_NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  if (error instanceof DocumentMemberNotFoundError) {
    return new HttpError({
      cause: error,
      message: DocumentErrorMessage.MEMBER_NOT_FOUND,
      status: HttpCode.NOT_FOUND,
    });
  }

  return error;
};

export { toHttpError };
