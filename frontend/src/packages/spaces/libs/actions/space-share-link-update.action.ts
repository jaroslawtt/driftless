"use server";
import {
  type SpaceShareLinkResponseDto,
  SpacesApiPath,
  spaceRoleUpdateValidationSchema,
  spaceShareLinkValidationSchema,
} from "@shared/index";
import { type z } from "zod";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// PUT /spaces/:id/share-link { role }: turns the space link on, or changes
// its role and keeps its token (ADR-0020, decision 4).
const spaceShareLinkUpdateAction = async (
  spaceId: string,
  payload: z.input<typeof spaceRoleUpdateValidationSchema>,
  next?: string,
): Promise<SpacesActionResult<SpaceShareLinkResponseDto>> => {
  const body = spaceRoleUpdateValidationSchema.safeParse(payload);

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_SHARE_LINK, { id: spaceId }),
    ids: [spaceId],
    options: { method: "PUT", body: body.data },
    response: spaceShareLinkValidationSchema,
    next,
  });
};

export { spaceShareLinkUpdateAction };
