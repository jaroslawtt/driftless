import { type z } from "zod";
import { type userSignIn } from "../validation-schemas/user-sign-in.validation-schema";

type UserSignInRequestDto = z.infer<typeof userSignIn>;

export { type UserSignInRequestDto };
