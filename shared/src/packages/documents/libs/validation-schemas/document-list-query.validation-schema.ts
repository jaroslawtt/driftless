import { z } from "zod";
import { hasControlCharacter } from "../../../users/users";
import {
  DocumentEditedWithin,
  DocumentListScope,
  DocumentListSort,
  DocumentValidationRule,
} from "../enums/enums";

// Digits only: "1e1", "1.0", " 2" and "" are refused rather than coerced.
// z.int() then refuses a number past Number.MAX_SAFE_INTEGER.
const positiveInteger = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.int().min(1));

// A text filter (ADR-0012, decision 1): no control character anywhere in
// what was sent, then 1 to LIST_TEXT_MAX_LENGTH characters once trimmed, so
// "", "   " and a value past the limit are refused rather than ignored.
// The checks run in order: the control characters are looked for before
// trim drops a tab or a line break at an end. Characters are code points,
// not UTF-16 units: zod 4.6 measures a string's min and max that way, so an
// emoji counts once (pinned by a test).
const listText = z
  .string()
  .refine((value) => !hasControlCharacter(value))
  .trim()
  .min(1)
  .max(DocumentValidationRule.LIST_TEXT_MAX_LENGTH);

const DELETED_SORTS = new Set<string>([
  DocumentListSort.DELETED_DESC,
  DocumentListSort.DELETED_ASC,
]);

// The query string of GET /documents. A missing key takes its default; one
// present but invalid is a 422. The rules between keys sit here rather than
// in the controller, so the frontend reads a query by the same rules
// (ticket document-filters/01, «Решения»).
const documentListQuery = z
  .object({
    page: positiveInteger.optional().default(1),
    pageSize: positiveInteger
      .pipe(z.int().max(DocumentValidationRule.PAGE_SIZE_MAX))
      .optional()
      .default(DocumentValidationRule.PAGE_SIZE_DEFAULT),
    // No schema default: a missing scope stays absent and the backend reads
    // it as `owned`, so a caller that builds this query for owned documents
    // need not name the scope.
    scope: z.enum(DocumentListScope).optional(),
    // The filters and the order (ADR-0012, decisions 1 and 3). No default:
    // a missing filter filters nothing, a missing sort is
    // getDefaultDocumentListSort(scope).
    edited: z.enum(DocumentEditedWithin).optional(),
    title: listText.optional(),
    owner: listText.optional(),
    q: listText.optional(),
    sort: z.enum(DocumentListSort).optional(),
  })
  .superRefine(({ owner, scope, sort }, context) => {
    // Only a shared document has an owner other than the caller.
    if (owner !== undefined && scope !== DocumentListScope.SHARED) {
      context.addIssue({
        code: "custom",
        message: "owner requires scope=shared",
        path: ["owner"],
      });
    }

    // Only a document in Trash has a `trashed_at` to order by.
    if (
      sort !== undefined &&
      DELETED_SORTS.has(sort) &&
      scope !== DocumentListScope.TRASHED
    ) {
      context.addIssue({
        code: "custom",
        message: "deleted sorts require scope=trashed",
        path: ["sort"],
      });
    }
  });

export { documentListQuery };
