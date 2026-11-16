"use server";
import {
  type SpaceSharingResponseDto,
  SpacesApiPath,
  spaceSharingValidationSchema,
} from "@shared/index";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";

// GET /spaces/:id/sharing (ADR-0020, decision 4): the owner's view of the
// space link and its members, read each time the Share space dialog opens.
const spaceSharingGetAction = async (
  spaceId: string,
  next?: string,
): Promise<SpacesActionResult<SpaceSharingResponseDto>> => {
  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_SHARING, { id: spaceId }),
    ids: [spaceId],
    options: { method: "GET" },
    response: spaceSharingValidationSchema,
    next,
  });
};

export { spaceSharingGetAction };
