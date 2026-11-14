import { describe, expect, it } from "vitest";
import {
  formatDocumentVersionBytes,
  formatDocumentVersionDate,
  getDocumentVersionAuthor,
  getDocumentVersionTitle,
  isDocumentVersionProtected,
} from "./get-document-version-labels.helper";

const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";

describe("getDocumentVersionTitle", () => {
  it("uses a checkpoint's name, else the kind", () => {
    expect(getDocumentVersionTitle({ kind: "named", name: "Draft 1" })).toBe(
      "Draft 1",
    );
    expect(getDocumentVersionTitle({ kind: "baseline", name: null })).toBe(
      "Starting version",
    );
    expect(getDocumentVersionTitle({ kind: "automatic", name: null })).toBe(
      "Automatic version",
    );
    expect(
      getDocumentVersionTitle({ kind: "before-restore", name: null }),
    ).toBe("Before restore");
  });
});

describe("getDocumentVersionAuthor", () => {
  const members = new Map([[THEM, "alan@example.com"]]);

  it("says You for the signed-in user's checkpoint", () => {
    expect(
      getDocumentVersionAuthor(
        { kind: "named", checkpointCreatorId: ME },
        ME,
        members,
      ),
    ).toBe("You");
  });

  it("names a known member and keeps others neutral", () => {
    expect(
      getDocumentVersionAuthor(
        { kind: "named", checkpointCreatorId: THEM },
        ME,
        members,
      ),
    ).toBe("alan@example.com");
    expect(
      getDocumentVersionAuthor(
        { kind: "named", checkpointCreatorId: THEM },
        ME,
        new Map(),
      ),
    ).toBe("Another collaborator");
  });

  it("calls a checkpoint whose creator is gone a former collaborator", () => {
    expect(
      getDocumentVersionAuthor(
        { kind: "named", checkpointCreatorId: null },
        ME,
        members,
      ),
    ).toBe("Former collaborator");
  });

  it("calls automatic points Automatic whatever the creator field holds", () => {
    expect(
      getDocumentVersionAuthor(
        { kind: "automatic", checkpointCreatorId: ME },
        ME,
        members,
      ),
    ).toBe("Automatic");
    expect(
      getDocumentVersionAuthor(
        { kind: "baseline", checkpointCreatorId: null },
        ME,
        members,
      ),
    ).toBe("Automatic");
  });
});

describe("isDocumentVersionProtected", () => {
  it("protects named and before-restore versions only", () => {
    expect(isDocumentVersionProtected({ kind: "named" })).toBe(true);
    expect(isDocumentVersionProtected({ kind: "before-restore" })).toBe(true);
    expect(isDocumentVersionProtected({ kind: "automatic" })).toBe(false);
    expect(isDocumentVersionProtected({ kind: "baseline" })).toBe(false);
  });
});

describe("formatting", () => {
  it("formats bytes", () => {
    expect(formatDocumentVersionBytes(512)).toBe("512 B");
    expect(formatDocumentVersionBytes(2048)).toBe("2.0 KB");
    expect(formatDocumentVersionBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });

  it("formats a date in a given zone", () => {
    expect(
      formatDocumentVersionDate("2026-11-01T10:00:00.000Z", "UTC"),
    ).toContain("Nov 1, 2026");
  });
});
