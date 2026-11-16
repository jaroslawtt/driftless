import { z } from "zod";
import { DocumentCommentLimit } from "../constants/constants";

// Code points, not UTF-16 units: an emoji counts once.
const countCodePoints = (value: string): number => Array.from(value).length;

// The text of a comment: trimmed, 1–2000 code points, well-formed UTF-16,
// no control characters except a line feed (ADR-0019, decision 7).
const documentCommentBodyValidationSchema = z
  .string()
  .trim()
  .refine((body) => {
    const length = countCodePoints(body);

    return (
      body.isWellFormed() &&
      length >= 1 &&
      length <= DocumentCommentLimit.BODY_MAX_CODE_POINTS &&
      !/[^\P{Cc}\n]/u.test(body)
    );
  }, "Comment must contain 1–2000 Unicode characters, no control characters except a line break");

// The selected text the author saw, up to 200 code points (the client cuts it
// on a grapheme and adds an ellipsis); no control characters at all.
const documentCommentQuoteValidationSchema = z
  .string()
  .refine(
    (quote) =>
      quote.isWellFormed() &&
      countCodePoints(quote) <= DocumentCommentLimit.QUOTE_MAX_CODE_POINTS &&
      !/\p{Cc}/u.test(quote),
    "Quote must be at most 200 Unicode characters without control characters",
  );

// Standard base64 of Y.encodeRelativePosition; the decoded size is at most
// 256 bytes. The server decodes the position itself (Y.decodeRelativePosition).
const documentCommentPositionValidationSchema = z
  .string()
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u)
  .min(1)
  .refine(
    (value) =>
      Math.floor((value.length * 3) / 4) -
        (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0) <=
      DocumentCommentLimit.ANCHOR_POSITION_MAX_BYTES,
    "Anchor position is too large",
  );

const documentCommentRequestIdValidationSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);

const documentCommentAnchorValidationSchema = z.strictObject({
  start: documentCommentPositionValidationSchema,
  end: documentCommentPositionValidationSchema,
});

// One mention: `[start, end)` in code points of the (trimmed) body (ADR-0021,
// decision 5). The text is not compared with the name.
const documentCommentMentionValidationSchema = z
  .strictObject({
    userId: z.guid(),
    start: z
      .number()
      .int()
      .min(0)
      .max(DocumentCommentLimit.BODY_MAX_CODE_POINTS),
    end: z.number().int().min(1).max(DocumentCommentLimit.BODY_MAX_CODE_POINTS),
  })
  .refine(({ end, start }) => end > start, "A mention must not be empty");

// At most 20, ranges inside the body, none overlapping; absent means none.
const documentCommentMentionsValidationSchema = z
  .array(documentCommentMentionValidationSchema)
  .max(DocumentCommentLimit.MENTIONS_MAX)
  .optional();

type MentionRange = { end: number; start: number };

// Whether the ranges lie inside a body of `length` code points and none
// overlaps another. Used by the request schemas, which know the body.
const areMentionRangesValid = (
  mentions: readonly MentionRange[],
  length: number,
): boolean => {
  const sorted = [...mentions].sort((a, b) => a.start - b.start);

  return sorted.every(
    (mention, index) =>
      mention.end <= length &&
      (index === 0 || (sorted[index - 1]?.end ?? 0) <= mention.start),
  );
};

// `q` of `GET /documents/:id/mentionable`: 0–100 code points, no control
// characters, empty allowed (the first candidates).
const documentMentionableQueryValidationSchema = z.strictObject({
  q: z
    .string()
    .refine(
      (q) =>
        q.isWellFormed() &&
        countCodePoints(q) <=
          DocumentCommentLimit.MENTIONABLE_QUERY_MAX_CODE_POINTS &&
        !/\p{Cc}/u.test(q),
      "q must be at most 100 characters without control characters",
    )
    .default(""),
});

export {
  areMentionRangesValid,
  documentCommentMentionValidationSchema,
  documentCommentMentionsValidationSchema,
  documentMentionableQueryValidationSchema,
  documentCommentAnchorValidationSchema,
  documentCommentBodyValidationSchema,
  documentCommentPositionValidationSchema,
  documentCommentQuoteValidationSchema,
  documentCommentRequestIdValidationSchema,
};
