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
  accountAvatarRemoveAction,
  accountEmailChangeAction,
  accountPasswordChangeAction,
  accountProfileUpdateAction,
  accountSessionRevokeAction,
  accountSessionsListAction,
  accountSessionsRevokeOthersAction,
} from "~/packages/users/users";

const refresh = vi.fn();

vi.mock("~/packages/google-sign-in/google-sign-in", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  googleLinkCancelAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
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

// The Email and Password rows of the Sign-in card open their form with
// "Change"; an open row shows "Cancel" there instead.
const openRow = (region: HTMLElement): void => {
  const toggle = within(region).queryByRole("button", { name: "Change" });

  if (toggle !== null) {
    fireEvent.click(toggle);
  }
};

const typePasswords = (current: string, next: string): void => {
  openRow(passwordRegion());
  fireEvent.input(within(passwordRegion()).getByLabelText("Current password"), {
    target: { value: current },
  });
  fireEvent.input(within(passwordRegion()).getByLabelText("New password"), {
    target: { value: next },
  });
};

const ACCOUNT = {
  id: "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  email: "ada@example.com",
  fullName: "Ada Lovelace",
};

const renderSettings = (sessions: SessionsList = loaded([CURRENT])) => {
  return render(
    <AccountSettings
      avatarVersion={null}
      email={ACCOUNT.email}
      fullName={ACCOUNT.fullName}
      google={{ status: "off" }}
      googleReturn={{ pendingEmail: null, status: null }}
      initialSessions={sessions}
      publications={{ status: "off" }}
      userId={ACCOUNT.id}
    />,
  );
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("Sessions", () => {
  it("lists the device, when it began and was last used, this device first and marked", () => {
    renderSettings(loaded([CURRENT, OTHER, OLD]));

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
    renderSettings(loaded([CURRENT]));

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
    renderSettings(loaded([CURRENT, OTHER]));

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
    renderSettings(loaded([CURRENT, OTHER]));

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
    renderSettings(loaded([CURRENT, OTHER, OLD]));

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
    renderSettings(loaded([CURRENT, OTHER]));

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
    renderSettings({ status: "error" });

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
    renderSettings(loaded([CURRENT, OTHER]));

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
    expect(within(passwordRegion()).getByLabelText("New password")).toHaveValue(
      "babbage42",
    );
    expect(accountSessionsListAction).not.toHaveBeenCalled();
  });

  it("success clears the fields, says so and reads the sessions again; one request at a time", async () => {
    const change = deferred<{ status: "success"; data: null }>();

    vi.mocked(accountPasswordChangeAction).mockReturnValue(change.promise);
    vi.mocked(accountSessionsListAction).mockResolvedValue(
      listAnswer([CURRENT]),
    );
    renderSettings(loaded([CURRENT, OTHER]));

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
    expect(
      within(passwordRegion()).getByLabelText("Current password"),
    ).toHaveValue("");
    expect(within(passwordRegion()).getByLabelText("New password")).toHaveValue(
      "",
    );
    await waitFor(() => {
      expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1);
    });
  });

  it("a weak new password is refused before any request", async () => {
    renderSettings(loaded([CURRENT]));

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
    renderSettings(loaded([CURRENT]));

    typePasswords("lovelace1", "babbage42");
    fireEvent.click(
      within(passwordRegion()).getByRole("button", { name: "Change password" }),
    );

    expect(
      await within(passwordRegion()).findByRole("alert"),
    ).toHaveTextContent("Too many attempts. Try again later.");
  });
});

const profileRegion = (): HTMLElement => {
  return screen.getByRole("region", { name: "Profile" });
};

// The name's form: the photo above it has its own status and alert lines.
const profileForm = (): HTMLElement => {
  const form = profileRegion().querySelector("form");

  if (form === null) {
    throw new Error("The Profile section has no form");
  }

  return form;
};

const emailRegion = (): HTMLElement => {
  return screen.getByRole("region", { name: "Email" });
};

const typeEmailChange = (email: string, password: string): void => {
  openRow(emailRegion());
  fireEvent.input(within(emailRegion()).getByLabelText("New email"), {
    target: { value: email },
  });
  fireEvent.input(within(emailRegion()).getByLabelText("Current password"), {
    target: { value: password },
  });
};

describe("Profile", () => {
  it("holds the photo: Remove refreshes the page so the user menu draws the initials", async () => {
    vi.mocked(accountAvatarRemoveAction).mockResolvedValue({
      status: "success",
      data: null,
    });
    render(
      <AccountSettings
        avatarVersion={4}
        email={ACCOUNT.email}
        fullName={ACCOUNT.fullName}
        google={{ status: "off" }}
        googleReturn={{ pendingEmail: null, status: null }}
        initialSessions={loaded([CURRENT])}
        publications={{ status: "off" }}
        userId={ACCOUNT.id}
      />,
    );

    fireEvent.click(
      within(profileRegion()).getByRole("button", { name: "Remove photo" }),
    );

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
    expect(
      within(profileRegion()).queryByRole("button", { name: "Remove photo" }),
    ).toBeNull();
  });

  it("shows the current name; Save sends the trimmed name, then shows the server's answer and refreshes the page", async () => {
    const answer =
      deferred<Awaited<ReturnType<typeof accountProfileUpdateAction>>>();

    vi.mocked(accountProfileUpdateAction).mockReturnValue(answer.promise);
    renderSettings();

    const field = within(profileRegion()).getByLabelText("Full name");

    expect(field).toHaveValue("Ada Lovelace");
    fireEvent.input(field, { target: { value: "  Grace Hopper " } });
    fireEvent.click(
      within(profileRegion()).getByRole("button", { name: "Save" }),
    );

    await waitFor(() => {
      expect(accountProfileUpdateAction).toHaveBeenCalledWith({
        fullName: "Grace Hopper",
      });
    });

    const pending = within(profileRegion()).getByRole("button", {
      name: /Saving…/u,
    });

    expect(pending).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(pending);
    expect(accountProfileUpdateAction).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      answer.resolve({
        status: "success",
        data: { user: { ...ACCOUNT, fullName: "Grace Hopper" } },
      });
      await answer.promise;
    });

    expect(within(profileForm()).getByRole("status")).toHaveTextContent(
      "Name saved.",
    );
    expect(field).toHaveValue("Grace Hopper");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a name the rules refuse is said at the field and nothing is sent", async () => {
    renderSettings();

    const field = within(profileRegion()).getByLabelText("Full name");

    for (const [value, message] of [
      ["A", "Full name must be at least 2 characters"],
      ["A".repeat(101), "Full name must be at most 100 characters"],
      ["Ada\u0007", "Full name contains characters that are not allowed"],
    ] as const) {
      fireEvent.input(field, { target: { value } });
      fireEvent.click(
        within(profileRegion()).getByRole("button", { name: "Save" }),
      );

      expect(await within(profileRegion()).findByText(message)).toBeVisible();
    }

    expect(accountProfileUpdateAction).not.toHaveBeenCalled();
  });

  it("a refusal is an alert; the typed name stays and nothing refreshes", async () => {
    vi.mocked(accountProfileUpdateAction).mockResolvedValue({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });
    renderSettings();

    const field = within(profileRegion()).getByLabelText("Full name");

    fireEvent.input(field, { target: { value: "Grace Hopper" } });
    fireEvent.click(
      within(profileRegion()).getByRole("button", { name: "Save" }),
    );

    expect(await within(profileForm()).findByRole("alert")).toHaveTextContent(
      "Too many attempts. Try again later.",
    );
    expect(field).toHaveValue("Grace Hopper");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("Email", () => {
  it("names the current address; success clears the fields, names the new address and refreshes the page", async () => {
    vi.mocked(accountEmailChangeAction).mockResolvedValue({
      status: "success",
      data: { user: { ...ACCOUNT, email: "grace@example.com" } },
    });
    renderSettings();

    expect(emailRegion()).toHaveTextContent(
      "You sign in with ada@example.com.",
    );

    typeEmailChange(" Grace@Example.com ", "lovelace1");
    fireEvent.click(
      within(emailRegion()).getByRole("button", { name: "Change email" }),
    );

    expect(
      await within(emailRegion()).findByText(
        "Email changed to grace@example.com. A notice went to your previous address.",
      ),
    ).toHaveAttribute("role", "status");
    expect(accountEmailChangeAction).toHaveBeenCalledWith({
      email: "Grace@Example.com",
      password: "lovelace1",
    });
    expect(emailRegion()).toHaveTextContent(
      "You sign in with grace@example.com.",
    );
    expect(within(emailRegion()).getByLabelText("New email")).toHaveValue("");
    expect(
      within(emailRegion()).getByLabelText("Current password"),
    ).toHaveValue("");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("an address another account holds is an alert with the sign-up message; the text stays and focus goes to the address", async () => {
    vi.mocked(accountEmailChangeAction).mockResolvedValue({
      status: "error",
      reason: "email-taken",
      message: "An account with this email already exists",
    });
    renderSettings();
    typeEmailChange("grace@example.com", "lovelace1");
    fireEvent.click(
      within(emailRegion()).getByRole("button", { name: "Change email" }),
    );

    expect(await within(emailRegion()).findByRole("alert")).toHaveTextContent(
      "An account with this email already exists",
    );

    const field = within(emailRegion()).getByLabelText("New email");

    expect(field).toHaveValue("grace@example.com");
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("a wrong password is an alert and focus goes to the password", async () => {
    vi.mocked(accountEmailChangeAction).mockResolvedValue({
      status: "error",
      reason: "wrong-password",
      message: "The current password is incorrect",
    });
    renderSettings();
    typeEmailChange("grace@example.com", "not-the-one1");
    fireEvent.click(
      within(emailRegion()).getByRole("button", { name: "Change email" }),
    );

    expect(await within(emailRegion()).findByRole("alert")).toHaveTextContent(
      "The current password is incorrect",
    );
    await waitFor(() => {
      expect(
        within(emailRegion()).getByLabelText("Current password"),
      ).toHaveFocus();
    });
  });

  it("the account's own address, in another case, is said at the field and nothing is sent", async () => {
    renderSettings();
    typeEmailChange(" ADA@example.com", "lovelace1");
    fireEvent.click(
      within(emailRegion()).getByRole("button", { name: "Change email" }),
    );

    expect(
      await within(emailRegion()).findByText(
        "This is already the email of your account",
      ),
    ).toBeVisible();
    expect(accountEmailChangeAction).not.toHaveBeenCalled();
  });

  it("has an Export all documents section whose dialog downloads the account's documents", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    vi.stubGlobal("fetch", fetchMock);

    try {
      renderSettings();

      expect(
        screen.getByRole("heading", { name: "Export all documents" }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Export…" }));

      const dialog = await screen.findByRole("dialog", {
        name: "Export documents",
      });

      fireEvent.click(within(dialog).getByRole("button", { name: "Download" }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        "/api/documents/export?scope=account&format=markdown&preflight=1",
      );
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

// The Offline card ("Make available offline", moved from the user menu)
// sits between Appearance and Data, on the page and in its table of contents.
describe("Table of contents", () => {
  it("lists the cards in page order, Offline between Appearance and Data", () => {
    renderSettings();

    const navigation = screen.getByRole("navigation", { name: "On this page" });

    expect(
      within(navigation)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      "Profile",
      "Sign-in",
      "Sessions",
      "Appearance",
      "Offline",
      "Data",
      "Delete account",
    ]);
    expect(
      within(navigation).getByRole("link", { name: "Offline" }),
    ).toHaveAttribute("href", "#settings-offline");

    const cardIds = screen
      .getAllByRole("region")
      .map((region) => region.id)
      .filter((id) => id.startsWith("settings-"));

    expect(cardIds.slice(cardIds.indexOf("settings-appearance"))).toEqual([
      "settings-appearance",
      "settings-offline",
      "settings-data",
      "settings-danger-zone",
    ]);
    expect(
      within(screen.getByRole("region", { name: "Offline" })).getByRole(
        "switch",
        { name: "Make available offline" },
      ),
    ).toBeInTheDocument();
  });
});
