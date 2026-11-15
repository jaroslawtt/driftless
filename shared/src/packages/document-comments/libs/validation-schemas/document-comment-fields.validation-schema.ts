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

export {
  documentCommentAnchorValidationSchema,
  documentCommentBodyValidationSchema,
  documentCommentPositionValidationSchema,
  documentCommentQuoteValidationSchema,
  documentCommentRequestIdValidationSchema,
};
