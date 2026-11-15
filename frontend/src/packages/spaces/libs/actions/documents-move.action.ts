"use server";
import {
  ApiPath,
  documentMoveValidationSchema,
  DocumentsApiPath,
} from "@shared/index";
import { z } from "zod";
import { requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// POST /documents/move { ids, spaceId, folderId } (ADR-0020, decisions 3 and
// 6): one request puts the whole selection into a space, a folder of it, or
// takes it out of every space (`spaceId` null). All or nothing, 204. The body
// is checked as the backend checks it before anything is sent.
const documentsMoveAction = async (
  ids: string[],
  target: { spaceId: string | null; folderId: string | null },
  next?: string,
): Promise<SpacesActionResult<null>> => {
  const body = documentMoveValidationSchema.safeParse({ ids, ...target });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: `${ApiPath.DOCUMENTS}${DocumentsApiPath.MOVE}`,
    ids: [],
    options: { method: "POST", body: body.data },
    response: z.null(),
    next,
  });
};

export { documentsMoveAction };
