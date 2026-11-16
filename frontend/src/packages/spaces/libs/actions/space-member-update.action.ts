"use server";
import {
  type SpaceMemberResponseDto,
  SpacesApiPath,
  spaceMemberValidationSchema,
  spaceRoleUpdateValidationSchema,
} from "@shared/index";
import { type z } from "zod";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// PATCH /spaces/:id/members/:userId { role }: the member's new role, which
// the backend applies to every document of the space (ADR-0020, decision 4).
const spaceMemberUpdateAction = async (
  spaceId: string,
  userId: string,
  payload: z.input<typeof spaceRoleUpdateValidationSchema>,
  next?: string,
): Promise<SpacesActionResult<SpaceMemberResponseDto>> => {
  const body = spaceRoleUpdateValidationSchema.safeParse(payload);

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_MEMBERS_$USER_ID, {
      id: spaceId,
      userId,
    }),
    ids: [spaceId, userId],
    options: { method: "PATCH", body: body.data },
    response: spaceMemberValidationSchema,
    next,
  });
};

export { spaceMemberUpdateAction };
