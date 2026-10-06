import { type z } from "zod";
import { type collaborationTicketResponseValidationSchema } from "../validation-schemas/validation-schemas";

type CollaborationTicketResponseDto = z.infer<
  typeof collaborationTicketResponseValidationSchema
>;

export { type CollaborationTicketResponseDto };
