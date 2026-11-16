import { AttachmentErrorCode } from "@shared/index";
import { describe, expect, it } from "vitest";
import {
  AttachmentMessage,
  getAttachmentMessage,
  getFileRefusal,
} from "./get-attachment-message.helper";

const file = (size: number, type: string): File => {
  return new File([new Uint8Array(size)], "x", { type });
};

describe("getFileRefusal", () => {
  it("refuses an empty file and a file over 25 MB", () => {
    expect(getFileRefusal(file(0, "text/plain"))).toBe(AttachmentMessage.EMPTY);
    expect(getFileRefusal(file(25 * 1024 * 1024 + 1, "text/plain"))).toBe(
      AttachmentMessage.FILE_TOO_LARGE,
    );
  });

  it("refuses a picture over 10 MB but not another file of that size", () => {
    const size = 11 * 1024 * 1024;

    expect(getFileRefusal(file(size, "image/png"))).toBe(
      AttachmentMessage.IMAGE_TOO_LARGE,
    );
    expect(getFileRefusal(file(size, "application/pdf"))).toBeNull();
  });
});

describe("getAttachmentMessage", () => {
  it("gives a text for every code, by the code before the reason", () => {
    for (const code of Object.values(AttachmentErrorCode)) {
      expect(getAttachmentMessage("refused", code)).not.toBe(
        AttachmentMessage.GENERIC,
      );
    }

    expect(
      getAttachmentMessage("refused", AttachmentErrorCode.STORAGE_UNAVAILABLE),
    ).toBe(AttachmentMessage.STORAGE);
    expect(
      getAttachmentMessage("refused", AttachmentErrorCode.OWNER_QUOTA),
    ).toBe(AttachmentMessage.OWNER_QUOTA);
  });

  it("tells a lost connection and a viewer apart", () => {
    expect(getAttachmentMessage("unreachable")).toBe(AttachmentMessage.NETWORK);
    expect(getAttachmentMessage("forbidden")).toBe(AttachmentMessage.VIEW_ONLY);
  });
});
