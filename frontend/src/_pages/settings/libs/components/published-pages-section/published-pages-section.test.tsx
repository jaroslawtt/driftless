import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSettings } from "../account-settings/account-settings";
import { PublishedPagesSection } from "./published-pages-section";
import {
  accountPublicationsListAction,
  documentPublicationUnpublishAction,
} from "~/packages/document-publications/document-publications";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("~/packages/document-publications/document-publications", () => ({
  accountPublicationsListAction: vi.fn(),
  documentPublicationUnpublishAction: vi.fn(),
}));
vi.mock("~/packages/users/users", () => ({
  accountAvatarRemoveAction: vi.fn(),
  accountAvatarUploadAction: vi.fn(),
  accountDeleteAction: vi.fn(),
  accountDeletionStatusAction: vi.fn(),
  accountDeletionSummaryAction: vi.fn(),
  accountEmailChangeAction: vi.fn(),
  accountGoogleDisconnectAction: vi.fn(),
  accountGoogleGetAction: vi.fn(),
  accountGoogleLinkAction: vi.fn(),
  accountPasswordChangeAction: vi.fn(),
  accountPasswordSetupAction: vi.fn(),
  accountProfileUpdateAction: vi.fn(),
  accountSessionRevokeAction: vi.fn(),
  accountSessionsListAction: vi.fn(),
  accountSessionsRevokeOthersAction: vi.fn(),
}));
vi.mock("~/packages/google-sign-in/google-sign-in", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  googleLinkCancelAction: vi.fn(),
}));

const FIRST = {
  documentId: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d",
  title: "Weekly plan",
  token: "first-published-token-".padEnd(43, "a"),
  publishedAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-22T10:00:00.000Z",
};
const SECOND = {
  documentId: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  title: "Roadmap",
  token: "second-published-token-".padEnd(43, "b"),
  publishedAt: "2026-11-18T08:00:00.000Z",
  updatedAt: "2026-11-19T08:00:00.000Z",
};

const writeText = vi.fn((_text: string) => Promise.resolve());

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("PublishedPagesSection", () => {
  it("lists the pages with their date and no email or name", () => {
    render(
      <PublishedPagesSection
        initial={{ status: "on", items: [FIRST, SECOND] }}
      />,
    );

    const items = screen.getAllByRole("listitem");

    expect(items).toHaveLength(2);
    expect(
      within(items[0] as HTMLElement).getByText("Weekly plan"),
    ).toBeVisible();
    expect(
      within(items[0] as HTMLElement).getByText("Published 2026-11-20"),
    ).toBeVisible();
  });

  it("says so when nothing is published", () => {
    render(<PublishedPagesSection initial={{ status: "on", items: [] }} />);

    expect(screen.getByText("You haven't published anything")).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("Copy link puts /p/<token> only into the clipboard", async () => {
    render(
      <PublishedPagesSection initial={{ status: "on", items: [FIRST] }} />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Copy link to Weekly plan" }),
    );
    await flush();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/p/${FIRST.token}`,
    );
  });

  it("Unpublish asks first, then shows the list the server answers", async () => {
    vi.mocked(documentPublicationUnpublishAction).mockResolvedValue({
      status: "success",
      data: null,
    });
    vi.mocked(accountPublicationsListAction).mockResolvedValue({
      status: "success",
      data: { items: [SECOND] },
    });

    render(
      <PublishedPagesSection
        initial={{ status: "on", items: [FIRST, SECOND] }}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Unpublish Weekly plan" }),
    );

    const confirmation = await screen.findByRole("alertdialog");

    expect(
      within(confirmation).getByText(
        "The link will stop working for good. Publishing again makes a new link.",
      ),
    ).toBeVisible();
    expect(documentPublicationUnpublishAction).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Unpublish" }),
    );

    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
    });
    expect(documentPublicationUnpublishAction).toHaveBeenCalledExactlyOnceWith(
      FIRST.documentId,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Unpublished Weekly plan.",
    );
  });

  it("one request at a time: buttons are aria-disabled while one is out", async () => {
    let settle: (value: { status: "success"; data: null }) => void = () =>
      undefined;

    vi.mocked(documentPublicationUnpublishAction).mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    vi.mocked(accountPublicationsListAction).mockResolvedValue({
      status: "success",
      data: { items: [] },
    });

    render(
      <PublishedPagesSection initial={{ status: "on", items: [FIRST] }} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Unpublish Weekly plan" }),
    );
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Unpublish",
      }),
    );
    await flush();

    expect(
      screen.getByRole("button", { name: "Copy link to Weekly plan" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Unpublish Weekly plan" }),
    ).toHaveAttribute("aria-disabled", "true");

    settle({ status: "success", data: null });
    await waitFor(() => {
      expect(screen.getByText("You haven't published anything")).toBeVisible();
    });
  });

  it("a refusal is an alert and the list is read again", async () => {
    vi.mocked(documentPublicationUnpublishAction).mockResolvedValue({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });
    vi.mocked(accountPublicationsListAction).mockResolvedValue({
      status: "success",
      data: { items: [FIRST] },
    });

    render(
      <PublishedPagesSection initial={{ status: "on", items: [FIRST] }} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Unpublish Weekly plan" }),
    );
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Unpublish",
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByText("Too many attempts. Try again later."),
      ).toBeVisible();
    });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("AccountSettings: Published pages", () => {
  const renderSettings = (
    publications: Parameters<typeof AccountSettings>[0]["publications"],
  ): void => {
    render(
      <AccountSettings
        avatarVersion={null}
        email="ada@example.com"
        fullName="Ada Lovelace"
        google={{ status: "off" }}
        googleReturn={{ pendingEmail: null, status: null }}
        initialSessions={{ status: "loaded", items: [], readAt: "2026-11-17" }}
        publications={publications}
        userId="user-id"
      />,
    );
  };

  it("has no section when publishing is off (the backend's 404)", () => {
    renderSettings({ status: "off" });

    expect(
      screen.queryByRole("heading", { name: "Published pages" }),
    ).toBeNull();
  });

  it("draws the section when publishing is on", () => {
    renderSettings({ status: "on", items: [FIRST] });

    expect(
      screen.getByRole("heading", { name: "Published pages" }),
    ).toBeVisible();
  });
});
