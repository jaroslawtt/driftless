"use server";
import {
  type SpaceFolderDto,
  SpacesApiPath,
  spaceFolderCreateValidationSchema,
  spaceFolderValidationSchema,
} from "@shared/index";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// POST /spaces/:id/folders { name } (ADR-0020).
const spaceFolderCreateAction = async (
  spaceId: string,
  name: string,
  next?: string,
): Promise<SpacesActionResult<SpaceFolderDto>> => {
  const body = spaceFolderCreateValidationSchema.safeParse({ name });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_FOLDERS, { id: spaceId }),
    ids: [spaceId],
    options: { method: "POST", body: body.data },
    response: spaceFolderValidationSchema,
    next,
  });
};

export { spaceFolderCreateAction };
