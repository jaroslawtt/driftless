"use server";
import { SpacesApiPath } from "@shared/index";
import { z } from "zod";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";

// DELETE /spaces/:id/folders/:folderId (ADR-0020): the folder's documents
// land in the space's root, in the same transaction.
const spaceFolderDeleteAction = async (
  spaceId: string,
  folderId: string,
  next?: string,
): Promise<SpacesActionResult<null>> => {
  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID_FOLDERS_$FOLDER_ID, {
      id: spaceId,
      folderId,
    }),
    ids: [spaceId, folderId],
    options: { method: "DELETE" },
    response: z.null(),
    next,
  });
};

export { spaceFolderDeleteAction };
