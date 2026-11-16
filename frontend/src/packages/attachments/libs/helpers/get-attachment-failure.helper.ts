import {
  AttachmentErrorCode,
  type AttachmentErrorCodeValue,
} from "@shared/index";
import { type AttachmentsFailure } from "../types/types";

const CODES: ReadonlySet<string> = new Set(Object.values(AttachmentErrorCode));

const isAttachmentErrorCode = (
  value: unknown,
): value is AttachmentErrorCodeValue => {
  return typeof value === "string" && CODES.has(value);
};

const FAILURE_BY_STATUS_CODE: Partial<Record<number, AttachmentsFailure>> = {
  400: "invalid",
  401: "unauthorized",
  403: "forbidden",
  404: "not-found",
  411: "invalid",
  413: "invalid",
  422: "invalid",
  429: "rate-limited",
};

/**
 * The reason of a refused attachment call, from the HTTP status and the
 * `code` the answer carried. Shared by the server actions and the browser's
 * upload, which read the same answers (the backend's, passed on by the
 * bridge). A code the shared list knows wins: it is what the caller words.
 */
const getAttachmentFailure = (
  statusCode: null | number,
  code?: unknown,
): AttachmentsFailure => {
  if (statusCode === null) {
    return "unreachable";
  }

  if (isAttachmentErrorCode(code)) {
    return "refused";
  }

  return FAILURE_BY_STATUS_CODE[statusCode] ?? "error";
};

export { getAttachmentFailure, isAttachmentErrorCode };
