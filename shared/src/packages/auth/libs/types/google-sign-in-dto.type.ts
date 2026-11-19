import { type z } from "zod";
import {
  type googleAuthorizationResponse,
  type googleEnabledResponse,
  type googleLinkRequiredResponse,
  type googleSignInRequest,
} from "../validation-schemas/google-sign-in.validation-schema";

type GoogleAuthorizationResponseDto = z.infer<
  typeof googleAuthorizationResponse
>;
type GoogleEnabledResponseDto = z.infer<typeof googleEnabledResponse>;
type GoogleLinkRequiredResponseDto = z.infer<typeof googleLinkRequiredResponse>;
type GoogleSignInRequestDto = z.infer<typeof googleSignInRequest>;

export {
  type GoogleAuthorizationResponseDto,
  type GoogleEnabledResponseDto,
  type GoogleLinkRequiredResponseDto,
  type GoogleSignInRequestDto,
};
