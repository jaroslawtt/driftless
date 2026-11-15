import { z } from "zod";
import { hasControlCharacter } from "../../../users/users";
import { SpaceRule } from "../constants/constants";

// The name of a space or a folder (ADR-0020, decision 5): trimmed, 1 to
// NAME_MAX_CODE_POINTS Unicode code points, well-formed UTF-16, no control
// characters. Names need not be unique.
const spaceName = z
  .string()
  .trim()
  .refine((name) => {
    const length = Array.from(name).length;

    return (
      name.isWellFormed() &&
      length >= 1 &&
      length <= SpaceRule.NAME_MAX_CODE_POINTS &&
      !hasControlCharacter(name)
    );
  }, "Name must contain 1–100 Unicode characters without control characters");

export { spaceName };
