import { describe, expect, it } from "vitest";
import { getTrashMessage } from "./get-trash-message.helper";

describe("getTrashMessage", () => {
  it.each([
    [1, 0, "Moved to Trash"],
    [1, 1, "Moved to Trash and unpublished"],
    [3, 0, "3 documents moved to Trash"],
    [3, 1, "3 documents moved to Trash, 1 unpublished"],
    [3, 3, "3 documents moved to Trash, 3 unpublished"],
  ])("%i moved, %i unpublished: %s", (count, unpublished, text) => {
    expect(getTrashMessage(count, unpublished)).toBe(text);
  });
});
