import { z } from "zod";
import { DocumentVersionLimit } from "../constants/constants";
const documentVersionCreateValidationSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .refine((name) => {
      const characters = Array.from(name);
      return (
        name.isWellFormed() &&
        characters.length >= 1 &&
        characters.length <= DocumentVersionLimit.NAME_MAX_CHARACTERS &&
        !/\p{Cc}/u.test(name)
      );
    }, "Name must contain 1–120 Unicode characters without control characters"),
});
export { documentVersionCreateValidationSchema };
