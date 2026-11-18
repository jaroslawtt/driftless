import { type AttachmentDto, AttachmentErrorCode } from "@shared/index";
import { type ImportAttachment } from "../../../import-document/libs/types/types";
import {
  AttachmentMessage,
  getAttachmentMessage,
  getFileRefusal,
} from "~/_pages/document-editor/libs/helpers/get-attachment-message.helper";
import {
  uploadAttachment,
  type UploadAttachmentResult,
} from "~/packages/attachments/attachments";

// A 429 is waited out and the same file sent again, this many times at
// most; the wait is the `Retry-After` the answer named, else the limiter's
// own two seconds, never over a minute.
const RATE_LIMIT_ATTEMPTS = 8;
const DEFAULT_RETRY_SECONDS = 2;
const MAX_RETRY_SECONDS = 60;

type UploadOutcome =
  | { attachment: AttachmentDto; status: "uploaded" }
  | { message: string; status: "refused" };

type UploadImportAttachmentsOptions = {
  attachments: readonly ImportAttachment[];
  documentId: string;
  // Called before each file goes: how many are done, how many in all.
  onProgress?: (done: number, total: number) => void;
  // For tests.
  upload?: (options: {
    documentId: string;
    file: File;
  }) => Promise<UploadAttachmentResult>;
  wait?: (milliseconds: number) => Promise<void>;
};

const sleep = async (milliseconds: number): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
};

// What ends the run for the files still waiting: the same answer would come
// for each (the owner's storage is full, the session or the access is gone).
const isRunEnding = (result: UploadAttachmentResult): boolean => {
  if (result.status !== "error") {
    return false;
  }

  return (
    result.code === AttachmentErrorCode.OWNER_QUOTA ||
    result.reason === "unauthorized" ||
    result.reason === "not-found" ||
    result.reason === "forbidden"
  );
};

// Uploads the pictures and files an import found, one at a time, through the
// attachments bridge (ADR-0025, decision 5; ADR-0022). The answers line up
// with `attachments`; an entry with no bytes has none (`null`: nothing to
// upload, the text already says it was not imported). A refused file is its
// own outcome and the rest go on, except where the same refusal would come
// for each of them (an owner's full storage, a gone session or access): the
// rest take that outcome unsent. The name is the one the file had; the
// server finds the type by the first bytes.
const uploadImportAttachments = async ({
  attachments,
  documentId,
  onProgress,
  upload = uploadAttachment,
  wait = sleep,
}: UploadImportAttachmentsOptions): Promise<(null | UploadOutcome)[]> => {
  const outcomes: (null | UploadOutcome)[] = attachments.map(() => null);
  const total = attachments.filter((entry) => entry.bytes !== null).length;
  let done = 0;
  let ending: null | UploadOutcome = null;

  for (const [index, entry] of attachments.entries()) {
    if (entry.bytes === null) {
      continue;
    }

    if (ending !== null) {
      outcomes[index] = ending;
      done += 1;

      continue;
    }

    onProgress?.(done, total);

    const file = new File([entry.bytes.slice()], entry.name, {
      type: entry.contentType ?? "",
    });
    const refusal = getFileRefusal(file);

    if (refusal !== null) {
      outcomes[index] = { status: "refused", message: refusal };
      done += 1;

      continue;
    }

    let result: UploadAttachmentResult = await upload({ documentId, file });

    for (
      let attempt = 1;
      attempt < RATE_LIMIT_ATTEMPTS &&
      result.status === "error" &&
      result.reason === "rate-limited";
      attempt += 1
    ) {
      const seconds = Math.min(
        Math.max(result.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS, 1),
        MAX_RETRY_SECONDS,
      );

      await wait(seconds * 1000);
      result = await upload({ documentId, file });
    }

    done += 1;

    if (result.status === "created") {
      outcomes[index] = { status: "uploaded", attachment: result.attachment };
    } else {
      const outcome: UploadOutcome = {
        status: "refused",
        message:
          result.status === "error"
            ? getAttachmentMessage(result.reason, result.code)
            : AttachmentMessage.GENERIC,
      };

      outcomes[index] = outcome;

      if (isRunEnding(result)) {
        ending = outcome;
      }
    }
  }

  onProgress?.(total, total);

  return outcomes;
};

export {
  uploadImportAttachments,
  type UploadImportAttachmentsOptions,
  type UploadOutcome,
};
