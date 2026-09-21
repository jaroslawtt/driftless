import { type z } from "zod";
import { type userSignUp } from "../validation-schemas/user-sign-up.validation-schema";

type UserSignUpRequestDto = z.infer<typeof userSignUp>;

export { type UserSignUpRequestDto };
