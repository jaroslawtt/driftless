import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
} from "@shared/index";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Doc } from "yjs";
import { WEEKLY_PLAN_CONTENT } from "../../constants/constants";
import { CollaborativeDocumentWorkspace } from "./collaborative-document-workspace";

const connection = vi.hoisted(() => ({ isSynced: false }));
const yDocument = new Doc();

documentContentToYXmlFragment(
  documentContentValidationSchema.parse(WEEKLY_PLAN_CONTENT),
  yDocument.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
);

vi.mock("../document-save-provider/document-save-provider", () => ({
  useDocumentSave: () => ({
    access: "owner",
    collaboration: {
      isSynced: connection.isSynced,
      status: "saved",
      hasChanged: false,
    },
    yDocument,
    presence: null,
    reportContentError: vi.fn(),
    isTextFocusRequested: false,
  }),
}));

const props = {
  title: "Weekly plan",
  content: WEEKLY_PLAN_CONTENT,
  editedLabel: "Edited 2 minutes ago",
  createdLabel: "Created today",
  documentId: "11111111-2222-4333-8444-555555555555",
};

const getScrollArea = (): HTMLElement => {
  const article = screen.getByRole("article", { name: "Weekly plan" });
  const scrollArea = article.parentElement?.parentElement;

  if (scrollArea === null || scrollArea === undefined) {
    throw new Error("Document scroll area is missing");
  }

  return scrollArea;
};

afterEach(() => {
  connection.isSynced = false;
});

describe("CollaborativeDocumentWorkspace scroll position", () => {
  it("keeps the latest reader scroll offset when sync replaces the static workspace", async () => {
    const { rerender } = render(<CollaborativeDocumentWorkspace {...props} />);

    // jsdom does not lay out text, but scrollTop belongs to the real scroll
    // element. A remount without restoration resets this value to zero.
    getScrollArea().scrollTop = 120;
    getScrollArea().scrollTop = 240;
    connection.isSynced = true;
    rerender(<CollaborativeDocumentWorkspace {...props} />);
    await screen.findByRole("textbox", { name: "Document text" });

    expect(getScrollArea().scrollTop).toBe(240);

    getScrollArea().scrollTop = 360;
    rerender(
      <CollaborativeDocumentWorkspace
        {...props}
        editedLabel="Edited just now"
      />,
    );
    expect(getScrollArea().scrollTop).toBe(360);
  });

  it("starts a different document at the top instead of reusing its predecessor's offset", async () => {
    const { rerender } = render(
      <CollaborativeDocumentWorkspace key="first-document" {...props} />,
    );

    getScrollArea().scrollTop = 240;
    rerender(
      <CollaborativeDocumentWorkspace key="second-document" {...props} />,
    );
    expect(getScrollArea().scrollTop).toBe(0);

    connection.isSynced = true;
    rerender(
      <CollaborativeDocumentWorkspace key="second-document" {...props} />,
    );
    await screen.findByRole("textbox", { name: "Document text" });
    expect(getScrollArea().scrollTop).toBe(0);
  });
});
