import { z } from "zod";
import { UserValidationMessage } from "../enums/enums";
import {
  userEmail,
  userFullName,
  userNewPassword,
} from "./user-credential-fields.validation-schema";

const userSignUp = z.object({
  fullName: userFullName,
  email: userEmail,
  password: userNewPassword,
  hasAcceptedTerms: z
    .boolean()
    .refine(
      (hasAccepted) => hasAccepted,
      UserValidationMessage.TERMS_NOT_ACCEPTED,
    ),
});

export { userSignUp };
