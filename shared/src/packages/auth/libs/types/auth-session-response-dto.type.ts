import { type z } from "zod";
import { type authSessionResponse } from "../validation-schemas/auth-session-response.validation-schema";

type AuthSessionResponseDto = z.infer<typeof authSessionResponse>;

export { type AuthSessionResponseDto };
