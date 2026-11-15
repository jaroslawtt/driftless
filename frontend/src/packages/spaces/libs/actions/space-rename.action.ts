"use server";
import {
  type SpaceDto,
  SpacesApiPath,
  spaceRenameValidationSchema,
  spaceValidationSchema,
} from "@shared/index";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// PATCH /spaces/:id { name } (ADR-0020).
const spaceRenameAction = async (
  id: string,
  name: string,
  next?: string,
): Promise<SpacesActionResult<SpaceDto>> => {
  const body = spaceRenameValidationSchema.safeParse({ name });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID, { id }),
    ids: [id],
    options: { method: "PATCH", body: body.data },
    response: spaceValidationSchema,
    next,
  });
};

export { spaceRenameAction };
