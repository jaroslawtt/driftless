import { type z } from "zod";
import { type authMeResponse } from "../validation-schemas/auth-me-response.validation-schema";

type AuthMeResponseDto = z.infer<typeof authMeResponse>;

export { type AuthMeResponseDto };
