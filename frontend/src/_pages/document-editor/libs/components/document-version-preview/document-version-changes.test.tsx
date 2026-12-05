import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDocumentVersionDiff } from "../../hooks/hooks";
import { DocumentVersionChanges } from "./document-version-changes";

vi.mock("../../hooks/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/hooks")>()),
  useDocumentVersionDiff: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const CONTENT = {
  type: "doc" as const,
  content: [{ type: "paragraph" as const }],
};

const renderComparing = () => {
  vi.mocked(useDocumentVersionDiff).mockReturnValue({ status: "computing" });

  return render(
    <DocumentVersionChanges
      earlier={{ id: "a", label: "Draft one · 1 Nov", content: CONTENT }}
      later={{ id: "b", label: "Draft two · 2 Nov", content: CONTENT }}
    />,
  );
};

describe("DocumentVersionChanges while it compares", () => {
  it("keeps the bar with both sides and draws the document's skeleton below it", async () => {
    renderComparing();

    const changes = screen.getByRole("region", {
      name: "Changes between versions",
    });
    const bar = changes.querySelector("[data-slot=version-changes-bar]");
    const status = within(changes).getByRole("status");

    expect(bar?.textContent).toContain("Draft one · 1 Nov");
    expect(bar?.textContent).toContain("Draft two · 2 Nov");
    expect(status.textContent).toBe("Comparing…");
    expect(status.className).toContain("sr-only");
    expect(changes.querySelector("[data-slot=spinner]")).toBeNull();
    expect(changes.querySelector("[data-version-skeleton]")).toBeNull();

    await waitFor(() => {
      expect(
        changes.querySelector("[data-version-skeleton=document]"),
      ).not.toBeNull();
    });

    const skeleton = changes.querySelector("[data-version-skeleton=document]");

    expect(skeleton?.getAttribute("aria-hidden")).toBe("true");
    // Below the bar, in the document's 640 px column.
    expect(bar?.contains(skeleton ?? null)).toBe(false);
    expect(skeleton?.closest(".max-w-\\[640px\\]")).not.toBeNull();
  });
});
