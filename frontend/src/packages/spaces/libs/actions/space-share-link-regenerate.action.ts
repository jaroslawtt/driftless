"use server";
import {
  type SpaceShareLinkResponseDto,
  SpacesApiPath,
  spaceShareLinkValidationSchema,
} from "@shared/index";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";

// POST /spaces/:id/share-link/regenerate: a new token, the role kept; the
// old link stops joining, members stay (ADR-0020, decision 4).
const spaceShareLinkRegenerateAction = async (
  spaceId: string,
  next?: string,
): Promise<SpacesActionResult<SpaceShareLinkResponseDto>> => {
  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_SHARE_LINK_REGENERATE, {
      id: spaceId,
    }),
    ids: [spaceId],
    options: { method: "POST" },
    response: spaceShareLinkValidationSchema,
    next,
  });
};

export { spaceShareLinkRegenerateAction };
