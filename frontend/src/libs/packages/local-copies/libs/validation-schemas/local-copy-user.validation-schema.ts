import { z } from "zod";

// The last signed-in user, as the meta store holds it (ADR-0014, decision
// 7): every page that draws the app's sidebar writes it, and the error
// page, which has no user of its own, signs out the user it names.
const localCopyUserValidationSchema = z.strictObject({
  userId: z.string().min(1),
  email: z.string().min(1),
});

export { localCopyUserValidationSchema };
