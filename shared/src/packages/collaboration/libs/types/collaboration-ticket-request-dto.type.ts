import { type z } from "zod";
import { type collaborationTicketRequestValidationSchema } from "../validation-schemas/validation-schemas";

type CollaborationTicketRequestDto = z.infer<
  typeof collaborationTicketRequestValidationSchema
>;

export { type CollaborationTicketRequestDto };
