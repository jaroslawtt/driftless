import { z } from "zod";
import {
  ATTACHMENT_FILE_TYPE,
  ATTACHMENT_IMAGE_TYPES,
  AttachmentErrorCode,
  AttachmentKind,
} from "../constants/constants";

const attachmentValidationSchema = z.strictObject({
  id: z.guid(),
  kind: z.enum([AttachmentKind.IMAGE, AttachmentKind.FILE]),
  name: z.string().min(1),
  size: z.number().int().nonnegative().safe(),
  contentType: z.enum([...ATTACHMENT_IMAGE_TYPES, ATTACHMENT_FILE_TYPE]),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});

const attachmentListValidationSchema = z.strictObject({
  items: z.array(attachmentValidationSchema),
});

const attachmentCopyValidationSchema = z.strictObject({
  sourceAttachmentId: z.guid(),
});

const attachmentErrorValidationSchema = z.strictObject({
  code: z.enum(Object.values(AttachmentErrorCode)),
  message: z.string(),
});

export {
  attachmentCopyValidationSchema,
  attachmentErrorValidationSchema,
  attachmentListValidationSchema,
  attachmentValidationSchema,
};
