import { type z } from "zod";
import { type collaborationCommentNoticeValidationSchema } from "../validation-schemas/validation-schemas";

type CollaborationCommentNotice = z.infer<
  typeof collaborationCommentNoticeValidationSchema
>;

export { type CollaborationCommentNotice };
