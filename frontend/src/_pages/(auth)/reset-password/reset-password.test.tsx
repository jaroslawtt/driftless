import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordPage } from "../forgot-password/forgot-password";
import { ResetPasswordPage } from "./reset-password";
import { getGoogleLink } from "~/packages/google-sign-in/api/api";
import {
  userPasswordResetConfirmAction,
  userPasswordResetRequestAction,
} from "~/packages/users/users";

const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));

vi.mock("~/packages/users/users", () => ({
  userPasswordResetConfirmAction: vi.fn(),
  userPasswordResetRequestAction: vi.fn(),
}));

vi.mock("~/packages/google-sign-in/api/api", () => ({
  getGoogleLink: vi.fn(),
}));

const renderForgotPassword = async (
  searchParams: Record<string, string | string[]> = {},
): Promise<void> => {
  render(
    await ForgotPasswordPage({ searchParams: Promise.resolve(searchParams) }),
  );
};

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";
const SAME_ANSWER = "If an account exists for this address, we sent a link";

const openAt = (url: string): void => {
  window.history.replaceState(null, "", url);
};

const typePassword = (value: string): void => {
  fireEvent.input(screen.getByLabelText("New password"), {
    target: { value },
  });
};

beforeEach(() => {
  openAt("/reset-password");
});

afterEach(() => {
  vi.clearAllMocks();
  openAt("/");
});

describe("ResetPasswordPage", () => {
  it("the server's render has no form and reads no fragment", () => {
    const html = renderToString(<ResetPasswordPage />);

    expect(html).toContain("Checking the link…");
    expect(html).not.toContain("New password");
  });

  it("reads the token from the fragment after mount, takes it out of the address and sends it only to the action", async () => {
    openAt(`/reset-password#token=${TOKEN}`);
    vi.mocked(userPasswordResetConfirmAction).mockResolvedValue({
      status: "success",
    });

    render(<ResetPasswordPage />);

    await screen.findByLabelText("New password");

    expect(window.location.hash).toBe("");
    expect(window.location.href).not.toContain(TOKEN);

    typePassword("babbage42");
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/sign-in?status=password-changed");
    });
    expect(userPasswordResetConfirmAction).toHaveBeenCalledWith({
      password: "babbage42",
      token: TOKEN,
    });
  });

  it("a weak password stays in the form, unsent", async () => {
    openAt(`/reset-password#token=${TOKEN}`);
    render(<ResetPasswordPage />);
    await screen.findByLabelText("New password");

    typePassword("nodigitshere");
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));

    expect(
      await screen.findByText("Password must contain at least one number"),
    ).toBeTruthy();
    expect(userPasswordResetConfirmAction).not.toHaveBeenCalled();
  });

  it.each([
    ["no fragment", "/reset-password"],
    ["a malformed token", "/reset-password#token=short"],
  ])(
    "%s: the link is invalid, with a way to ask for a new one",
    async (_case, url) => {
      openAt(url);
      render(<ResetPasswordPage />);

      expect(
        await screen.findByText(
          "This link is invalid or has expired. Request a new one.",
        ),
      ).toBeTruthy();
      expect(
        screen
          .getByRole("link", { name: "Request a new link" })
          .getAttribute("href"),
      ).toBe("/forgot-password");
    },
  );

  it("a token the backend refuses shows the invalid link; a 429 stays in the form", async () => {
    openAt(`/reset-password#token=${TOKEN}`);
    vi.mocked(userPasswordResetConfirmAction).mockResolvedValueOnce({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });
    render(<ResetPasswordPage />);
    await screen.findByLabelText("New password");

    typePassword("babbage42");
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));

    expect(
      await screen.findByText("Too many attempts. Try again later."),
    ).toBeTruthy();

    vi.mocked(userPasswordResetConfirmAction).mockResolvedValueOnce({
      status: "error",
      reason: "invalid-token",
      message: "This link is invalid or has expired. Request a new one.",
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Set new password" }));
      await Promise.resolve();
    });

    expect(
      await screen.findByRole("link", { name: "Request a new link" }),
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("ForgotPasswordPage", () => {
  it("starts with the pending Google link's address only when asked by the flag", async () => {
    vi.mocked(getGoogleLink).mockResolvedValue({
      linkToken: TOKEN,
      email: "ada@example.com",
    });

    await renderForgotPassword({ source: "google-link" });

    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(
      "ada@example.com",
    );

    cleanup();
    await renderForgotPassword();

    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");

    cleanup();
    vi.mocked(getGoogleLink).mockResolvedValue(null);
    await renderForgotPassword({ source: "google-link" });

    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");
  });

  it("answers every address with the same sentence", async () => {
    vi.mocked(userPasswordResetRequestAction).mockResolvedValue({
      status: "success",
      data: { message: SAME_ANSWER },
    });
    await renderForgotPassword();

    fireEvent.input(screen.getByLabelText("Email"), {
      target: { value: "ada@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(
      (
        await screen.findByText(`${SAME_ANSWER}. It works for an hour.`)
      ).getAttribute("role"),
    ).toBe("status");
    expect(userPasswordResetRequestAction).toHaveBeenCalledWith({
      email: "ada@example.com",
    });
  });

  it("a refusal stays in the form with the address kept", async () => {
    vi.mocked(userPasswordResetRequestAction).mockResolvedValue({
      status: "error",
      message: "Too many attempts. Try again later.",
    });
    await renderForgotPassword();

    fireEvent.input(screen.getByLabelText("Email"), {
      target: { value: "ada@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(
      await screen.findByText("Too many attempts. Try again later."),
    ).toBeTruthy();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(
      "ada@example.com",
    );
  });
});
