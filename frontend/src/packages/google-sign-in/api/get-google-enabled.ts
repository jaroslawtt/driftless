import {
  ApiPath,
  AuthApiPath,
  googleEnabledResponseValidationSchema,
} from "@shared/index";
import { cache } from "react";
import { requestApi } from "~/libs/packages/api/api";

// Whether the backend has Google sign-in on (ADR-0026, decision 10): the
// "Continue with Google" link is drawn only then. A failed request, or an
// answer off the schema, is "off": the pages are as they were before Google.
// cache() dedupes the call within one render.
const getGoogleEnabled = cache(async (): Promise<boolean> => {
  const result = await requestApi(`${ApiPath.AUTH}${AuthApiPath.GOOGLE}`, {
    method: "GET",
  });

  if (result.status === "error") {
    return false;
  }

  const response = googleEnabledResponseValidationSchema.safeParse(result.data);

  return response.success && response.data.enabled;
});

export { getGoogleEnabled };
