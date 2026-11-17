import { type AccountSessionDto } from "@shared/index";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type SessionsList } from "../../types/types";
import { AccountSettings } from "./account-settings";
import {
  accountPasswordChangeAction,
  accountSessionRevokeAction,
  accountSessionsListAction,
  accountSessionsRevokeOthersAction,
} from "~/packages/users/users";

vi.mock("~/packages/users/users", () => ({
  accountPasswordChangeAction: vi.fn(),
  accountSessionRevokeAction: vi.fn(),
  accountSessionsListAction: vi.fn(),
  accountSessionsRevokeOthersAction: vi.fn(),
}));

const READ_AT = "2026-11-17T12:00:00.000Z";
const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FIREFOX_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

const CURRENT: AccountSessionDto = {
  id: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d",
  userAgent: CHROME_MAC,
  createdAt: "2026-11-14T12:00:00.000Z",
  lastUsedAt: "2026-11-17T12:00:00.000Z",
  isCurrent: true,
};
const OTHER: AccountSessionDto = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  userAgent: FIREFOX_WINDOWS,
  createdAt: "2026-11-10T12:00:00.000Z",
  lastUsedAt: "2026-11-15T12:00:00.000Z",
  isCurrent: false,
};
const OLD: AccountSessionDto = {
  id: "5a6b7c8d-1e2f-4a3b-8c4d-9e0f1a2b3c4d",
  userAgent: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  lastUsedAt: "2026-11-01T12:00:00.000Z",
  isCurrent: false,
};

const loaded = (items: AccountSessionDto[]): SessionsList => ({
  status: "loaded",
  items,
  readAt: READ_AT,
});

const listAnswer = (items: AccountSessionDto[]) => ({
  status: "success" as const,
  data: { items },
});

const deferred = <T,>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
};

const sessionsRegion = (): HTMLElement => {
  return screen.getByRole("region", { name: "Sessions" });
};

const passwordRegion = (): HTMLElement => {
  return screen.getByRole("region", { name: "Password" });
};

const typePasswords = (current: string, next: string): void => {
  fireEvent.input(screen.getByLabelText("Current password"), {
    target: { value: current },
  });
  fireEvent.input(screen.getByLabelText("New password"), {
    target: { value: next },
  });
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("Sessions", () => {
  it("lists the device, when it began and was last used, this device first and marked", () => {
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER, OLD])} />);

    const items = within(sessionsRegion()).getAllByRole("listitem");

    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Chrome on macOS");
    expect(items[0]).toHaveTextContent("This device");
    expect(items[0]).toHaveTextContent("Signed in 3 days ago · Active now");
    expect(
      within(items[0] as HTMLElement).queryByRole("button"),
    ).not.toBeInTheDocument();
    expect(items[1]).toHaveTextContent("Firefox on Windows");
    expect(items[1]).not.toHaveTextContent("This device");
    expect(items[1]).toHaveTextContent("Last used 2 days ago");
    expect(items[2]).toHaveTextContent("Unknown device");
    expect(
      within(sessionsRegion()).getByRole("button", {
        name: "Sign out of Firefox on Windows, last used 2 days ago",
      }),
    ).toBeInTheDocument();
    expect(
      within(sessionsRegion()).getByRole("button", {
        name: "Sign out of all other sessions",
      }),
    ).toBeInTheDocument();
  });

  it("with no other session there is nothing to sign out", () => {
    render(<AccountSettings initialSessions={loaded([CURRENT])} />);

    expect(
      within(sessionsRegion()).queryByRole("button"),
    ).not.toBeInTheDocument();
  });

  it("Sign out ends that session, one request at a time, and draws the list the server answers", async () => {
    const revoke = deferred<{ status: "success"; data: null }>();

    vi.mocked(accountSessionRevokeAction).mockReturnValue(revoke.promise);
    vi.mocked(accountSessionsListAction).mockResolvedValue(
      listAnswer([CURRENT]),
    );
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER])} />);

    const button = within(sessionsRegion()).getByRole("button", {
      name: /^Sign out of Firefox on Windows/u,
    });

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    // A second press while the first is out sends nothing.
    fireEvent.click(button);
    expect(accountSessionRevokeAction).toHaveBeenCalledTimes(1);
    expect(accountSessionRevokeAction).toHaveBeenCalledWith(OTHER.id);
    // Nothing leaves the list before the server answers.
    expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(2);

    await act(async () => {
      revoke.resolve({ status: "success", data: null });
      await revoke.promise;
    });

    await waitFor(() => {
      expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1);
    });
    expect(within(sessionsRegion()).getByRole("status")).toHaveTextContent(
      "Signed out of Firefox on Windows.",
    );
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Sessions" }),
    );
  });

  it("a session already gone is said in an alert and the list is read again", async () => {
    vi.mocked(accountSessionRevokeAction).mockResolvedValue({
      status: "error",
      reason: "not-found",
      message: "Session not found",
    });
    vi.mocked(accountSessionsListAction).mockResolvedValue(
      listAnswer([CURRENT]),
    );
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER])} />);

    fireEvent.click(
      within(sessionsRegion()).getByRole("button", {
        name: /^Sign out of Firefox/u,
      }),
    );

    expect(
      await within(sessionsRegion()).findByText(
        "That session had already ended.",
      ),
    ).toHaveAttribute("role", "alert");
    expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1);
  });

  it("Sign out of all other sessions asks first, then says how many ended", async () => {
    vi.mocked(accountSessionsRevokeOthersAction).mockResolvedValue({
      status: "success",
      data: { revoked: 2 },
    });
    vi.mocked(accountSessionsListAction).mockResolvedValue(
      listAnswer([CURRENT]),
    );
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER, OLD])} />);

    fireEvent.click(
      within(sessionsRegion()).getByRole("button", {
        name: "Sign out of all other sessions",
      }),
    );

    const dialog = await screen.findByRole("alertdialog", {
      name: "Sign out of all other sessions?",
    });

    expect(accountSessionsRevokeOthersAction).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Sign out of other sessions",
      }),
    );

    expect(
      await within(sessionsRegion()).findByText(
        "Signed out of 2 other sessions.",
      ),
    ).toHaveAttribute("role", "status");
    expect(accountSessionsRevokeOthersAction).toHaveBeenCalledTimes(1);
    expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1);
  });

  it("Cancel changes nothing", async () => {
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER])} />);

    fireEvent.click(
      within(sessionsRegion()).getByRole("button", {
        name: "Sign out of all other sessions",
      }),
    );
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(accountSessionsRevokeOthersAction).not.toHaveBeenCalled();
    expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(2);
  });

  it("a list that failed to load offers to read it again", async () => {
    vi.mocked(accountSessionsListAction).mockResolvedValue(
      listAnswer([CURRENT]),
    );
    render(<AccountSettings initialSessions={{ status: "error" }} />);

    expect(
      within(sessionsRegion()).getByText("Couldn't load your sessions."),
    ).toHaveAttribute("role", "alert");
    fireEvent.click(
      within(sessionsRegion()).getByRole("button", { name: "Try again" }),
    );

    expect(
      await within(sessionsRegion()).findByText("Chrome on macOS"),
    ).toBeInTheDocument();
  });
});

describe("Password", () => {
  it("a wrong current password is an alert; the text stays and the list is not read again", async () => {
    vi.mocked(accountPasswordChangeAction).mockResolvedValue({
      status: "error",
      reason: "wrong-password",
      message: "The current password is incorrect",
    });
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER])} />);

    typePasswords("wrong-one1", "babbage42");
    fireEvent.click(
      within(passwordRegion()).getByRole("button", { name: "Change password" }),
    );

    expect(
      await within(passwordRegion()).findByRole("alert"),
    ).toHaveTextContent("The current password is incorrect");
    expect(accountPasswordChangeAction).toHaveBeenCalledWith({
      currentPassword: "wrong-one1",
      newPassword: "babbage42",
    });
    expect(screen.getByLabelText("New password")).toHaveValue("babbage42");
    expect(accountSessionsListAction).not.toHaveBeenCalled();
  });

  it("success clears the fields, says so and reads the sessions again; one request at a time", async () => {
    const change = deferred<{ status: "success"; data: null }>();

    vi.mocked(accountPasswordChangeAction).mockReturnValue(change.promise);
    vi.mocked(accountSessionsListAction).mockResolvedValue(
      listAnswer([CURRENT]),
    );
    render(<AccountSettings initialSessions={loaded([CURRENT, OTHER])} />);

    typePasswords("lovelace1", "babbage42");

    const button = within(passwordRegion()).getByRole("button", {
      name: "Change password",
    });

    fireEvent.click(button);
    await waitFor(() => {
      expect(accountPasswordChangeAction).toHaveBeenCalledTimes(1);
    });
    expect(
      within(passwordRegion()).getByRole("button", { name: /Changing…/u }),
    ).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(
      within(passwordRegion()).getByRole("button", { name: /Changing…/u }),
    );

    await act(async () => {
      change.resolve({ status: "success", data: null });
      await change.promise;
    });

    expect(
      await within(passwordRegion()).findByText(
        "Password changed. Your other sessions were signed out.",
      ),
    ).toHaveAttribute("role", "status");
    expect(accountPasswordChangeAction).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
    await waitFor(() => {
      expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1);
    });
  });

  it("a weak new password is refused before any request", async () => {
    render(<AccountSettings initialSessions={loaded([CURRENT])} />);

    typePasswords("lovelace1", "short");
    fireEvent.click(
      within(passwordRegion()).getByRole("button", { name: "Change password" }),
    );

    expect(
      await within(passwordRegion()).findByText(
        "Password must be at least 8 characters",
      ),
    ).toBeInTheDocument();
    expect(accountPasswordChangeAction).not.toHaveBeenCalled();
  });

  it("too many attempts is said in an alert", async () => {
    vi.mocked(accountPasswordChangeAction).mockResolvedValue({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });
    render(<AccountSettings initialSessions={loaded([CURRENT])} />);

    typePasswords("lovelace1", "babbage42");
    fireEvent.click(
      within(passwordRegion()).getByRole("button", { name: "Change password" }),
    );

    expect(
      await within(passwordRegion()).findByRole("alert"),
    ).toHaveTextContent("Too many attempts. Try again later.");
  });
});
