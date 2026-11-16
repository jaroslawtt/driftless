import { z } from "zod";
import {
  DocumentCommentLimit,
  DocumentCommentStatus,
} from "../constants/constants";
import {
  areMentionRangesValid,
  documentCommentAnchorValidationSchema,
  documentCommentBodyValidationSchema,
  documentCommentMentionsValidationSchema,
  documentCommentQuoteValidationSchema,
  documentCommentRequestIdValidationSchema,
} from "./document-comment-fields.validation-schema";

const MENTIONS_INSIDE_BODY =
  "Mentions must lie inside the text and not overlap";

// The ranges are in code points of the body as trimmed here.
const mentionsFitBody = ({
  body,
  mentions,
}: {
  body: string;
  mentions?: { end: number; start: number }[] | undefined;
}): boolean => areMentionRangesValid(mentions ?? [], Array.from(body).length);

const documentCommentThreadCreateValidationSchema = z
  .strictObject({
    requestId: documentCommentRequestIdValidationSchema,
    generation: z.guid(),
    anchor: documentCommentAnchorValidationSchema,
    quote: documentCommentQuoteValidationSchema,
    body: documentCommentBodyValidationSchema,
    mentions: documentCommentMentionsValidationSchema,
  })
  .refine(mentionsFitBody, MENTIONS_INSIDE_BODY);

const documentCommentReplyValidationSchema = z
  .strictObject({
    requestId: documentCommentRequestIdValidationSchema,
    body: documentCommentBodyValidationSchema,
    mentions: documentCommentMentionsValidationSchema,
  })
  .refine(mentionsFitBody, MENTIONS_INSIDE_BODY);

// The edit replaces the comment's mentions whole: none sent, none kept.
const documentCommentEditValidationSchema = z
  .strictObject({
    body: documentCommentBodyValidationSchema,
    mentions: documentCommentMentionsValidationSchema,
  })
  .refine(mentionsFitBody, MENTIONS_INSIDE_BODY);

// The cursor of the resolved pages: the last row's `updated_at` (with its
// microseconds), an underscore and its id. Only for `status=resolved`.
const CURSOR_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

const documentCommentListQueryValidationSchema = z
  .strictObject({
    status: z
      .enum([DocumentCommentStatus.OPEN, DocumentCommentStatus.RESOLVED])
      .default(DocumentCommentStatus.OPEN),
    before: z.string().regex(CURSOR_PATTERN).optional(),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(DocumentCommentLimit.PAGE_SIZE_MAX)
      .default(DocumentCommentLimit.PAGE_SIZE),
  })
  .refine(
    ({ before, status }) =>
      before === undefined || status === DocumentCommentStatus.RESOLVED,
    "before is only for resolved threads",
  );

export {
  documentCommentEditValidationSchema,
  documentCommentListQueryValidationSchema,
  documentCommentReplyValidationSchema,
  documentCommentThreadCreateValidationSchema,
};
