import { type z } from "zod";
import {
  type DocumentCommentErrorCode,
  type DocumentCommentStatus,
} from "../constants/constants";
import {
  type documentCommentEditValidationSchema,
  type documentCommentErrorValidationSchema,
  type documentCommentListQueryValidationSchema,
  type documentCommentListValidationSchema,
  type documentCommentReplyValidationSchema,
  type documentCommentThreadCreateValidationSchema,
  type documentCommentThreadDetailValidationSchema,
  type documentCommentThreadSummaryValidationSchema,
  type documentCommentValidationSchema,
} from "../validation-schemas/validation-schemas";

type DocumentCommentThreadCreateRequestDto = z.infer<
  typeof documentCommentThreadCreateValidationSchema
>;
type DocumentCommentReplyRequestDto = z.infer<
  typeof documentCommentReplyValidationSchema
>;
type DocumentCommentEditRequestDto = z.infer<
  typeof documentCommentEditValidationSchema
>;
type DocumentCommentListQueryDto = z.infer<
  typeof documentCommentListQueryValidationSchema
>;
type DocumentCommentDto = z.infer<typeof documentCommentValidationSchema>;
type DocumentCommentThreadSummaryDto = z.infer<
  typeof documentCommentThreadSummaryValidationSchema
>;
type DocumentCommentThreadDetailDto = z.infer<
  typeof documentCommentThreadDetailValidationSchema
>;
type DocumentCommentListResponseDto = z.infer<
  typeof documentCommentListValidationSchema
>;
type DocumentCommentErrorResponseDto = z.infer<
  typeof documentCommentErrorValidationSchema
>;
type DocumentCommentErrorCodeValue =
  (typeof DocumentCommentErrorCode)[keyof typeof DocumentCommentErrorCode];
type DocumentCommentStatusValue =
  (typeof DocumentCommentStatus)[keyof typeof DocumentCommentStatus];

export {
  type DocumentCommentDto,
  type DocumentCommentEditRequestDto,
  type DocumentCommentErrorCodeValue,
  type DocumentCommentErrorResponseDto,
  type DocumentCommentListQueryDto,
  type DocumentCommentListResponseDto,
  type DocumentCommentReplyRequestDto,
  type DocumentCommentStatusValue,
  type DocumentCommentThreadCreateRequestDto,
  type DocumentCommentThreadDetailDto,
  type DocumentCommentThreadSummaryDto,
};
