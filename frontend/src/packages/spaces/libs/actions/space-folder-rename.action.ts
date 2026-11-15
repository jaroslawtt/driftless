"use server";
import {
  type SpaceFolderDto,
  SpacesApiPath,
  spaceFolderRenameValidationSchema,
  spaceFolderValidationSchema,
} from "@shared/index";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// PATCH /spaces/:id/folders/:folderId { name } (ADR-0020).
const spaceFolderRenameAction = async (
  spaceId: string,
  folderId: string,
  name: string,
  next?: string,
): Promise<SpacesActionResult<SpaceFolderDto>> => {
  const body = spaceFolderRenameValidationSchema.safeParse({ name });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_FOLDERS_$FOLDER_ID, {
      id: spaceId,
      folderId,
    }),
    ids: [spaceId, folderId],
    options: { method: "PATCH", body: body.data },
    response: spaceFolderValidationSchema,
    next,
  });
};

export { spaceFolderRenameAction };
