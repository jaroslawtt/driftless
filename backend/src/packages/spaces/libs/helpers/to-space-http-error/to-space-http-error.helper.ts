import { SpaceErrorCode } from "@shared/index";
import { HTTPException } from "hono/http-exception";
import { SpaceError } from "../../exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";

const CODES = new Set<string>(Object.values(SpaceErrorCode));

// The answer of ADR-0020, decision 6, for a SpaceError: 404 `{ message }` for
// a space or folder the caller has no access to (403 for a member who tries
// the owner's action), 409 `{ code, message }` for a
// limit or a space that is not empty. HttpError answers `{ message }` only, so
// the 409 goes through Hono's HTTPException, which the server application
// lets through as it is. Any other error is returned unchanged.
const toSpaceHttpError = (error: unknown): unknown => {
  if (!(error instanceof SpaceError)) {
    return error;
  }

  if (CODES.has(error.code)) {
    return new HTTPException(HttpCode.CONFLICT, {
      res: Response.json(
        { code: error.code, message: error.message },
        { status: HttpCode.CONFLICT },
      ),
      cause: error,
    });
  }

  return new HttpError({
    cause: error,
    message: error.message,
    status:
      error.code === "forbidden" ? HttpCode.FORBIDDEN : HttpCode.NOT_FOUND,
  });
};

export { toSpaceHttpError };
