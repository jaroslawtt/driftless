import { type SpaceDto, spaceListValidationSchema } from "@shared/index";
import { cache } from "react";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// The signed-in user's own spaces with their folders, oldest first, from
// GET /spaces (ADR-0020). For server components only. Without a session
// cookie, or with one the backend rejects, requestApiWithSession redirects
// before this returns; any other failure throws. Cached for the request, as
// getDocument: the page and its metadata make one call.
const getSpaces = cache(async (): Promise<SpaceDto[]> => {
  const result = await requestApiWithSession("/spaces", { method: "GET" });

  if (result.status === "error") {
    throw new Error(result.message);
  }

  const response = spaceListValidationSchema.safeParse(result.data);

  if (!response.success) {
    throw new Error(GENERIC_ERROR_MESSAGE);
  }

  return response.data.spaces;
});

export { getSpaces };
