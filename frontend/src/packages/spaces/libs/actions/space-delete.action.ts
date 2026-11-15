"use server";
import { SpacesApiPath } from "@shared/index";
import { z } from "zod";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";

// DELETE /spaces/:id (ADR-0020): 204 only for a space that holds no document
// in any state, else 409 `space-not-empty`; its folders go with it.
const spaceDeleteAction = async (
  id: string,
  next?: string,
): Promise<SpacesActionResult<null>> => {
  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.$ID, { id }),
    ids: [id],
    options: { method: "DELETE" },
    response: z.null(),
    next,
  });
};

export { spaceDeleteAction };
