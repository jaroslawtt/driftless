"use server";
import {
  type SpaceDto,
  SpacesApiPath,
  spaceCreateValidationSchema,
  spaceValidationSchema,
} from "@shared/index";
import { getSpacesApiPath, requestSpaces } from "../helpers/helpers";
import { type SpacesActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";

// POST /spaces { name } (ADR-0020): a new space of the caller's. The name is
// checked as the backend checks it (trimmed, 1-100 code points).
const spaceCreateAction = async (
  name: string,
  next?: string,
): Promise<SpacesActionResult<SpaceDto>> => {
  const body = spaceCreateValidationSchema.safeParse({ name });

  if (!body.success) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  return await requestSpaces({
    path: getSpacesApiPath(SpacesApiPath.ROOT),
    ids: [],
    options: { method: "POST", body: body.data },
    response: spaceValidationSchema,
    next,
  });
};

export { spaceCreateAction };
