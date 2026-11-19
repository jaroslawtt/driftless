import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkGooglePage } from "./link-google";
import { getGoogleLink } from "~/packages/google-sign-in/api/api";
import {
  googleLinkAction,
  googleLinkCancelAction,
} from "~/packages/google-sign-in/google-sign-in";

const replace = vi.fn();
const redirect = vi.hoisted(() =>
  vi.fn((path: string): never => {
    throw new Error(`redirect:${path}`);
  }),
);

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
  redirect,
}));

vi.mock("~/packages/google-sign-in/google-sign-in", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/packages/google-sign-in/google-sign-in")
    >();

  return {
    ...actual,
    googleLinkAction: vi.fn(),
    googleLinkCancelAction: vi.fn(),
  };
});

vi.mock("~/packages/google-sign-in/api/api", () => ({
  getGoogleLink: vi.fn(),
}));

const LINK = { linkToken: "L".repeat(43), email: "ada@example.com" };

const renderPage = async (
  searchParams: Record<string, string> = {},
): Promise<void> => {
  render(await LinkGooglePage({ searchParams: Promise.resolve(searchParams) }));
};

const typePassword = (value: string): void => {
  fireEvent.input(screen.getByLabelText("Password"), { target: { value } });
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("LinkGooglePage", () => {
  it("names the Google address and offers the password, Forgot password and Cancel", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(LINK);

    await renderPage();

    expect(
      screen.getByText(
        /already exists\. Enter its password to connect Google\./,
      ),
    ).toBeTruthy();
    expect(screen.getByText("ada@example.com")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Forgot password?" })
        .getAttribute("href"),
    ).toBe("/forgot-password?source=google-link");
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("without a pending link goes back to sign-in, keeping next", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(null);

    await expect(renderPage({ next: "/documents/1" })).rejects.toThrow(
      "redirect:/sign-in?next=%2Fdocuments%2F1",
    );
  });

  it("a connected account goes on to /auth/complete with next", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(LINK);
    vi.mocked(googleLinkAction).mockResolvedValue({ status: "success" });
    await renderPage({ next: "/documents/1" });

    typePassword("lovelace1");
    fireEvent.click(screen.getByRole("button", { name: "Connect Google" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(
        "/auth/complete?next=%2Fdocuments%2F1",
      );
    });
    expect(googleLinkAction).toHaveBeenCalledWith("lovelace1", "/documents/1");
  });

  it("a wrong password is an alert and the typed text stays", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(LINK);
    vi.mocked(googleLinkAction).mockResolvedValue({
      status: "error",
      message: "That password isn't right. Try again.",
    });
    await renderPage();

    typePassword("wrong-one");
    fireEvent.click(screen.getByRole("button", { name: "Connect Google" }));

    const alert = await screen.findByText(
      "That password isn't right. Try again.",
    );

    expect(alert.getAttribute("role")).toBe("alert");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe(
      "wrong-one",
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it("a spent link goes to the sign-in status the action names", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(LINK);
    vi.mocked(googleLinkAction).mockResolvedValue({
      status: "redirect",
      path: "/sign-in?status=google-already-linked",
    });
    await renderPage();

    typePassword("lovelace1");
    fireEvent.click(screen.getByRole("button", { name: "Connect Google" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(
        "/sign-in?status=google-already-linked",
      );
    });
  });

  it("allows one request at a time", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(LINK);
    let finish: (value: { status: "success" }) => void = () => undefined;

    vi.mocked(googleLinkAction).mockImplementation(() => {
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    await renderPage();

    typePassword("lovelace1");

    const button = screen.getByRole("button", { name: "Connect Google" });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: /Connecting/ })
          .getAttribute("aria-disabled"),
      ).toBe("true");
    });
    expect(googleLinkAction).toHaveBeenCalledTimes(1);

    finish({ status: "success" });
  });

  it("Cancel drops the pending link and returns to sign-in", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue(LINK);
    vi.mocked(googleLinkCancelAction).mockResolvedValue(undefined);
    await renderPage({ next: "/documents/1" });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fdocuments%2F1");
    });
    expect(googleLinkCancelAction).toHaveBeenCalledTimes(1);
  });
});
