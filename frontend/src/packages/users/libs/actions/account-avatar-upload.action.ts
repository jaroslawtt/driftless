"use server";
import {
  AccountApiPath,
  AccountMessage,
  AccountRule,
  type AccountAvatarResponseDto,
  ApiPath,
  accountAvatarResponseValidationSchema,
} from "@shared/index";
import { redirect } from "next/navigation";
import { type AccountActionResult, type AccountFailure } from "../types/types";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext } from "~/libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiStreamWithSession } from "~/libs/packages/session/session";

// The form field the settings page puts the cropped picture into.
const AVATAR_FIELD = "avatar";

const FAILURE_BY_STATUS_CODE: Partial<Record<number, AccountFailure>> = {
  400: "invalid",
  411: "invalid",
  413: "invalid",
  422: "invalid",
  429: "rate-limited",
};

const readMessage = async (response: Response): Promise<string> => {
  const body: unknown = await response.json().catch(() => null);

  return typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
    ? body.message
    : GENERIC_ERROR_MESSAGE;
};

/**
 * PUT /account/avatar (ADR-0024, decision 9): the picture the browser already
 * cropped to 256×256 and encoded, sent as the request's raw bytes with their
 * length (the backend answers 411 without one). A server action, not a route
 * handler: the picture is at most 512 KiB, far under the 2 MB a server
 * action takes, and the page needs no upload progress. The backend checks
 * the bytes again (type by the first bytes, size, pixels); its 413 and 422
 * come back as `invalid` with its message, a 429 as `rate-limited`, a 401 is
 * a redirect to /session-expired with /settings as `next`.
 */
const accountAvatarUploadAction = async (
  formData: FormData,
): Promise<AccountActionResult<AccountAvatarResponseDto>> => {
  const file = formData.get(AVATAR_FIELD);

  if (!(file instanceof Blob) || file.size === 0) {
    return {
      status: "error",
      reason: "invalid",
      message: AccountMessage.INVALID_AVATAR,
    };
  }

  if (file.size > AccountRule.AVATAR_MAX_BYTES) {
    return {
      status: "error",
      reason: "invalid",
      message: AccountMessage.AVATAR_TOO_LARGE,
    };
  }

  const bytes = await file.arrayBuffer();
  let response: Awaited<ReturnType<typeof requestApiStreamWithSession>>;

  try {
    response = await requestApiStreamWithSession(
      `${ApiPath.ACCOUNT}${AccountApiPath.AVATAR}`,
      {
        method: "PUT",
        headers: {
          "content-length": String(bytes.byteLength),
          // Only a hint: the backend reads the type from the bytes.
          "content-type": "application/octet-stream",
        },
        body: bytes,
      },
    );
  } catch {
    return {
      status: "error",
      reason: "unreachable",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  if (!(response instanceof Response)) {
    redirect(getPathWithNext(AppRoute.SESSION_EXPIRED, AppRoute.SETTINGS));
  }

  if (!response.ok) {
    return {
      status: "error",
      reason: FAILURE_BY_STATUS_CODE[response.status] ?? "error",
      message: await readMessage(response),
    };
  }

  const data = accountAvatarResponseValidationSchema.safeParse(
    await response.json().catch(() => null),
  );

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", reason: "error", message: GENERIC_ERROR_MESSAGE };
};

export { accountAvatarUploadAction };
