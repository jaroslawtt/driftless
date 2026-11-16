"use server";
import { SpacesApiPath } from "@shared/index";
import { z } from "zod";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";

// DELETE /spaces/:id/share-link: 204. New joins stop; members keep access.
const spaceShareLinkDeleteAction = async (
  spaceId: string,
  next?: string,
): Promise<SpacesActionResult<null>> => {
  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_SHARE_LINK, { id: spaceId }),
    ids: [spaceId],
    options: { method: "DELETE" },
    response: z.null(),
    next,
  });
};

export { spaceShareLinkDeleteAction };
