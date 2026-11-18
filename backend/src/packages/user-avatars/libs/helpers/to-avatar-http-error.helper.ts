import { HTTPException } from "hono/http-exception";
import { UserAvatarError } from "../exceptions/exceptions";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";

const STATUS = {
  "avatar-dimensions": HttpCode.UNPROCESSABLE_ENTITY,
  "avatar-too-large": HttpCode.CONTENT_TOO_LARGE,
  "bad-length": HttpCode.BAD_REQUEST,
  "invalid-avatar": HttpCode.UNPROCESSABLE_ENTITY,
  "length-required": HttpCode.LENGTH_REQUIRED,
  "not-found": HttpCode.NOT_FOUND,
} as const satisfies Record<UserAvatarError["code"], number>;

const UNCODED: ReadonlySet<UserAvatarError["code"]> = new Set([
  "bad-length",
  "length-required",
  "not-found",
]);

// A refusal of the avatar routes as HTTP (ADR-0024, decisions 5 and 9): 413
// and 422 answer `{ code, message }` (HttpError answers `{ message }` only,
// so those go through Hono's HTTPException), 400, 411 and 404 `{ message }`.
// Anything else goes on to the caller's handling.
const toAvatarHttpError = (error: unknown): never => {
  if (!(error instanceof UserAvatarError)) {
    throw error;
  }

  const status = STATUS[error.code];

  if (UNCODED.has(error.code)) {
    throw new HttpError({ cause: error, message: error.message, status });
  }

  throw new HTTPException(status, {
    cause: error,
    res: Response.json(
      { code: error.code, message: error.message },
      { status },
    ),
  });
};

export { toAvatarHttpError };
