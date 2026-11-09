import { z } from "zod";
const documentVersionDeleteValidationSchema = z.strictObject({
  confirm: z.literal(true),
});
export { documentVersionDeleteValidationSchema };
