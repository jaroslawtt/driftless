import { type z } from "zod";
import {
  type DocumentCommentErrorCode,
  type DocumentCommentStatus,
  type DocumentCommentUnprocessableCode,
} from "../constants/constants";
import {
  type documentCommentEditValidationSchema,
  type documentCommentErrorValidationSchema,
  type documentCommentListQueryValidationSchema,
  type documentCommentListValidationSchema,
  type documentCommentMentionValidationSchema,
  type documentMentionableQueryValidationSchema,
  type documentMentionableValidationSchema,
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
type DocumentCommentMentionDto = z.infer<
  typeof documentCommentMentionValidationSchema
>;
type DocumentMentionableQueryDto = z.infer<
  typeof documentMentionableQueryValidationSchema
>;
type DocumentMentionableResponseDto = z.infer<
  typeof documentMentionableValidationSchema
>;
type DocumentCommentUnprocessableCodeValue =
  (typeof DocumentCommentUnprocessableCode)[keyof typeof DocumentCommentUnprocessableCode];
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
  type DocumentCommentMentionDto,
  type DocumentCommentReplyRequestDto,
  type DocumentCommentStatusValue,
  type DocumentCommentThreadCreateRequestDto,
  type DocumentCommentThreadDetailDto,
  type DocumentCommentThreadSummaryDto,
  type DocumentCommentUnprocessableCodeValue,
  type DocumentMentionableQueryDto,
  type DocumentMentionableResponseDto,
};
