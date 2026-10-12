import { type z } from "zod";
import { type collaborationUserValidationSchema } from "../validation-schemas/validation-schemas";

type CollaborationUser = z.infer<typeof collaborationUserValidationSchema>;

export { type CollaborationUser };
