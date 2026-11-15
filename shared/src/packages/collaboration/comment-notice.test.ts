import { describe, expect, it } from "vitest";
import { CollaborationYjsMessageType } from "./libs/enums/enums";
import { collaborationCommentNoticeValidationSchema } from "./libs/validation-schemas/validation-schemas";

const THREAD_ID = "00000000-0000-4000-8000-0000000000aa";

describe("collaborationCommentNoticeValidationSchema", () => {
  it("takes a thread id, a version and the deleted flag, and nothing else", () => {
    const notice = { threadId: THREAD_ID, version: 3, deleted: false };

    expect(collaborationCommentNoticeValidationSchema.parse(notice)).toEqual(
      notice,
    );
    expect(
      collaborationCommentNoticeValidationSchema.safeParse({
        ...notice,
        text: "no",
      }).success,
    ).toBe(false);
  });

  it.each([
    { threadId: "x", version: 1, deleted: false },
    { threadId: THREAD_ID, version: -1, deleted: false },
    { threadId: THREAD_ID, version: 1.5, deleted: false },
    { threadId: THREAD_ID, version: 2 ** 53, deleted: false },
    { threadId: THREAD_ID, version: 1, deleted: 1 },
  ])("refuses %o", (notice) => {
    expect(
      collaborationCommentNoticeValidationSchema.safeParse(notice).success,
    ).toBe(false);
  });

  it("COMMENTS is message type 5, next to the ack", () => {
    expect(CollaborationYjsMessageType.COMMENTS).toBe(5);
    expect(CollaborationYjsMessageType.ACK).toBe(4);
  });
});
