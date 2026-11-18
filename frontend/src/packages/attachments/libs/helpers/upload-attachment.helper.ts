import {
  ATTACHMENT_NAME_HEADER,
  attachmentErrorValidationSchema,
  attachmentValidationSchema,
} from "@shared/index";
import { type UploadAttachmentResult } from "../types/types";
import { getAttachmentFailure } from "./get-attachment-failure.helper";
import { getAttachmentUrl } from "./get-attachment-url.helper";

const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";

const HTTP_CREATED = 201;

type UploadProgress = { loaded: number; total: number };

type UploadAttachmentOptions = {
  documentId: string;
  file: File;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
};

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

const getMessage = (body: unknown): string => {
  if (typeof body === "object" && body !== null && "message" in body) {
    return typeof body.message === "string"
      ? body.message
      : GENERIC_ERROR_MESSAGE;
  }

  return GENERIC_ERROR_MESSAGE;
};

/**
 * Uploads a file to the bridge (`POST /api/documents/<id>/attachments`,
 * ADR-0022, decision 2) with `XMLHttpRequest`: `fetch` has no upload
 * progress. The body is the `File` itself, so the browser streams it from
 * disk and sets `Content-Length`; the name goes percent-encoded in
 * `X-Attachment-Name`. Settles, never rejects: `created` with the checked
 * attachment, `aborted` after `signal` fires, or `error` with a reason (and
 * the backend's `code` for a refusal that names one). `unauthorized` means
 * the session is gone: the caller sends the user to /session-expired (the
 * bridge never redirects). A 201 whose body is not an attachment is an
 * `error`, not a created file.
 */
const uploadAttachment = async ({
  documentId,
  file,
  onProgress,
  signal,
}: UploadAttachmentOptions): Promise<UploadAttachmentResult> => {
  return await new Promise<UploadAttachmentResult>((resolve) => {
    if (signal?.aborted === true) {
      resolve({ status: "aborted" });

      return;
    }

    const request = new XMLHttpRequest();
    const abort = (): void => {
      request.abort();
    };

    const settle = (result: UploadAttachmentResult): void => {
      signal?.removeEventListener("abort", abort);
      resolve(result);
    };

    const fail = (): void => {
      settle({
        status: "error",
        reason: "unreachable",
        message: GENERIC_ERROR_MESSAGE,
      });
    };

    request.open("POST", getAttachmentUrl(documentId));
    request.setRequestHeader(
      ATTACHMENT_NAME_HEADER,
      encodeURIComponent(file.name),
    );

    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onProgress?.({ loaded: event.loaded, total: event.total });
      }
    });

    request.addEventListener("load", () => {
      const body = readJson(request.responseText);

      if (request.status === HTTP_CREATED) {
        const attachment = attachmentValidationSchema.safeParse(body);

        settle(
          attachment.success
            ? { status: "created", attachment: attachment.data }
            : {
                status: "error",
                reason: "error",
                message: GENERIC_ERROR_MESSAGE,
              },
        );

        return;
      }

      const refusal = attachmentErrorValidationSchema.safeParse(body);
      const retryAfter = request.getResponseHeader("Retry-After");
      const retryAfterSeconds =
        retryAfter !== null && /^\d{1,5}$/.test(retryAfter.trim())
          ? Number(retryAfter.trim())
          : null;

      settle({
        status: "error",
        reason: getAttachmentFailure(
          request.status,
          refusal.success ? refusal.data.code : undefined,
        ),
        message: getMessage(body),
        ...(refusal.success ? { code: refusal.data.code } : {}),
        ...(retryAfterSeconds === null ? {} : { retryAfterSeconds }),
      });
    });

    request.addEventListener("error", fail);
    request.addEventListener("timeout", fail);
    request.addEventListener("abort", () => {
      settle({ status: "aborted" });
    });

    signal?.addEventListener("abort", abort, { once: true });
    request.send(file);
  });
};

export { uploadAttachment, type UploadAttachmentOptions };
