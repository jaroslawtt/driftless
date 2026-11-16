"use server";
import { SpacesApiPath } from "@shared/index";
import { z } from "zod";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";

// DELETE /spaces/:id/members/:userId: 204, also for a user who is no member.
// The user loses access to the space's documents, except those given to
// them on their own (ADR-0020, decision 1).
const spaceMemberDeleteAction = async (
  spaceId: string,
  userId: string,
  next?: string,
): Promise<SpacesActionResult<null>> => {
  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_MEMBERS_$USER_ID, {
      id: spaceId,
      userId,
    }),
    ids: [spaceId, userId],
    options: { method: "DELETE" },
    response: z.null(),
    next,
  });
};

export { spaceMemberDeleteAction };
