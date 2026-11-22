import {
  DocumentErrorMessage,
  DocumentPublicationMessage,
} from "@shared/index";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
} from "~/packages/documents/libs/exceptions/exceptions";

// The publication service's errors as answers: no access and Trash are the
// documents API's 404, a member a 403 (ADR-0008, decision 5), an empty bucket
// a 429 with `Retry-After`. Anything else passes on to the 500.
const toPublicationHttpError = (error: unknown): unknown => {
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

  if (error instanceof RateLimitedError) {
    return new HttpError({
      cause: error,
      headers: { "Retry-After": String(error.retryAfterSeconds) },
      message: DocumentPublicationMessage.RATE_LIMITED,
      status: HttpCode.TOO_MANY_REQUESTS,
    });
  }

  return error;
};

export { toPublicationHttpError };
