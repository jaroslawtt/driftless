import { type ActionResult } from "~/libs/types/types";

const isActionError = <T>(
  result: ActionResult<T>,
): result is Extract<ActionResult<T>, { status: "error" }> => {
  return result.status === "error";
};

export { isActionError };
