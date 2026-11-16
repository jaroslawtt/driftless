import { type z } from "zod";
import {
  type AttachmentErrorCode,
  type AttachmentKind,
} from "../constants/constants";
import {
  type attachmentCopyValidationSchema,
  type attachmentErrorValidationSchema,
  type attachmentListValidationSchema,
  type attachmentValidationSchema,
} from "../validation-schemas/validation-schemas";

type AttachmentDto = z.infer<typeof attachmentValidationSchema>;
type AttachmentListResponseDto = z.infer<typeof attachmentListValidationSchema>;
type AttachmentCopyRequestDto = z.infer<typeof attachmentCopyValidationSchema>;
type AttachmentErrorResponseDto = z.infer<
  typeof attachmentErrorValidationSchema
>;
type AttachmentErrorCodeValue =
  (typeof AttachmentErrorCode)[keyof typeof AttachmentErrorCode];
type AttachmentKindValue = (typeof AttachmentKind)[keyof typeof AttachmentKind];

export {
  type AttachmentCopyRequestDto,
  type AttachmentDto,
  type AttachmentErrorCodeValue,
  type AttachmentErrorResponseDto,
  type AttachmentKindValue,
  type AttachmentListResponseDto,
};
