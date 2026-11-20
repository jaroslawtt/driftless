import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountDeleteAction } from "./account-delete.action";
import { accountDeletionStatusAction } from "./account-deletion-status.action";
import { accountDeletionSummaryAction } from "./account-deletion-summary.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const USER_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const OTHER_ID = "9a1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const PAYLOAD = { email: "ada@example.com", password: "lovelace1" };
const ME = {
  user: { id: USER_ID, email: "ada@example.com", fullName: "Ada Lovelace" },
};

type Answer = Error | { body?: unknown; status: number };

// Answers each backend call in turn: GET /auth/me, then POST
// /account/delete, then GET /auth/me again when the outcome is unknown.
const stubFetch = (...answers: Answer[]): ReturnType<typeof vi.fn> => {
  const queue = [...answers];
  const fetchMock = vi.fn(() => {
    const answer = queue.shift();

    if (answer === undefined) {
      return Promise.reject(new Error("No more answers."));
    }

    if (answer instanceof Error) {
      return Promise.reject(answer);
    }

    return Promise.resolve(
      answer.body === undefined
        ? new Response(null, { status: answer.status })
        : Response.json(answer.body, { status: answer.status }),
    );
  });

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const calledPaths = (fetchMock: ReturnType<typeof vi.fn>): string[] => {
  return fetchMock.mock.calls.map((call) => {
    const [url, init] = call as [string, RequestInit];

    return `${init.method ?? "GET"} ${new URL(url).pathname}`;
  });
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const deletedCookies = (): string[] => {
  return cookieStore.delete.mock.calls.map((call) => {
    const [options] = call as [{ name: string }];

    return options.name;
  });
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: "raw-token" } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("accountDeleteAction", () => {
  it("checks the session's user, deletes with the password and email, and on 204 deletes the session cookies", async () => {
    const fetchMock = stubFetch({ status: 200, body: ME }, { status: 204 });

    await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual({
      status: "deleted",
    });
    expect(calledPaths(fetchMock)).toEqual([
      "GET /auth/me",
      "POST /account/delete",
    ]);

    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];

    expect(JSON.parse(init.body as string)).toEqual(PAYLOAD);
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer raw-token",
    );
    expect(deletedCookies().sort()).toEqual(["session", "session-expires"]);
  });

  it.each([
    [403, { code: "wrong-password", message: "Wrong" }, "wrong-password"],
    [422, { code: "email-mismatch", message: "Mismatch" }, "email-mismatch"],
    [422, { message: "Invalid delete payload" }, "invalid"],
    [429, { message: "Too many attempts. Try again later." }, "rate-limited"],
  ])(
    "a %i refusal is refused with its reason and keeps the cookies",
    async (status, body, reason) => {
      stubFetch({ status: 200, body: ME }, { status, body });

      const result = await accountDeleteAction(PAYLOAD, USER_ID);

      expect(result).toEqual(
        expect.objectContaining({ status: "refused", reason }),
      );
      expect(cookieStore.delete).not.toHaveBeenCalled();
    },
  );

  // ADR-0026, decision 5: an account with no password. Nothing was written,
  // so no GET /auth/me re-check and no cookie is touched.
  it("a 409 password-required is refused with its reason, no re-check, cookies kept", async () => {
    const fetchMock = stubFetch(
      { status: 200, body: ME },
      {
        status: 409,
        body: { code: "password-required", message: "Set a password first" },
      },
    );

    await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual(
      expect.objectContaining({
        status: "refused",
        reason: "password-required",
      }),
    );
    expect(calledPaths(fetchMock)).toEqual([
      "GET /auth/me",
      "POST /account/delete",
    ]);
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("an uncoded 409 is an unknown outcome: GET /auth/me decides", async () => {
    const fetchMock = stubFetch(
      { status: 200, body: ME },
      { status: 409, body: { message: "Conflict" } },
      { status: 200, body: ME },
    );

    await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual(
      expect.objectContaining({ status: "refused", reason: "not-deleted" }),
    );
    expect(calledPaths(fetchMock)).toEqual([
      "GET /auth/me",
      "POST /account/delete",
      "GET /auth/me",
    ]);
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("a session of another user than the page's deletes nothing: session-changed, no delete request", async () => {
    const fetchMock = stubFetch({
      status: 200,
      body: { user: { ...ME.user, id: OTHER_ID } },
    });

    await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual(
      expect.objectContaining({ status: "refused", reason: "session-changed" }),
    );
    expect(calledPaths(fetchMock)).toEqual(["GET /auth/me"]);
  });

  it("a session check that never reached the backend sent nothing: not-sent", async () => {
    const fetchMock = stubFetch(new TypeError("fetch failed"));

    await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual(
      expect.objectContaining({ status: "refused", reason: "not-sent" }),
    );
    expect(calledPaths(fetchMock)).toEqual(["GET /auth/me"]);
  });

  it("an off-schema payload is invalid before any request", async () => {
    const fetchMock = stubFetch();

    await expect(
      accountDeleteAction({ email: "x", password: "" }, USER_ID),
    ).resolves.toEqual(
      expect.objectContaining({ status: "refused", reason: "invalid" }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("an unknown outcome asks GET /auth/me with the same cookie", () => {
    it("401: the account is gone, the cookies are deleted, deleted", async () => {
      const fetchMock = stubFetch(
        { status: 200, body: ME },
        new TypeError("fetch failed"),
        { status: 401, body: { message: "Authentication required" } },
      );

      await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual({
        status: "deleted",
      });
      expect(calledPaths(fetchMock)).toEqual([
        "GET /auth/me",
        "POST /account/delete",
        "GET /auth/me",
      ]);
      expect(deletedCookies().sort()).toEqual(["session", "session-expires"]);
    });

    it("200: the account is still there, not-deleted, the cookies kept", async () => {
      stubFetch(
        { status: 200, body: ME },
        { status: 500 },
        { status: 200, body: ME },
      );

      await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual(
        expect.objectContaining({ status: "refused", reason: "not-deleted" }),
      );
      expect(cookieStore.delete).not.toHaveBeenCalled();
    });

    // Ticket account/09: a deletion that runs while another deletion of the
    // same account commits gets 401 from POST /account/delete. No redirect to
    // /session-expired (which would keep the browser's data of a deleted
    // account): the outcome is read as any unknown one, and GET /auth/me's
    // 401 makes it `deleted`.
    it("a 401 of the delete itself is not a redirect: GET /auth/me decides, 401 is deleted", async () => {
      const fetchMock = stubFetch(
        { status: 200, body: ME },
        { status: 401, body: { message: "Authentication required" } },
        { status: 401, body: { message: "Authentication required" } },
      );

      await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual({
        status: "deleted",
      });
      expect(calledPaths(fetchMock)).toEqual([
        "GET /auth/me",
        "POST /account/delete",
        "GET /auth/me",
      ]);
      expect(deletedCookies().sort()).toEqual(["session", "session-expires"]);
    });

    it("a 401 of the delete with the account still there (a session ended another way) is not-deleted, the cookies kept", async () => {
      stubFetch(
        { status: 200, body: ME },
        { status: 401, body: { message: "Authentication required" } },
        { status: 200, body: ME },
      );

      await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual(
        expect.objectContaining({ status: "refused", reason: "not-deleted" }),
      );
      expect(cookieStore.delete).not.toHaveBeenCalled();
    });

    it("no answer again: unknown, the cookies kept", async () => {
      stubFetch(
        { status: 200, body: ME },
        new TypeError("fetch failed"),
        new TypeError("fetch failed"),
      );

      await expect(accountDeleteAction(PAYLOAD, USER_ID)).resolves.toEqual({
        status: "unknown",
      });
      expect(cookieStore.delete).not.toHaveBeenCalled();
    });
  });
});

describe("accountDeletionStatusAction", () => {
  it("401 is deleted (cookies deleted), 200 exists, no answer unknown", async () => {
    stubFetch({ status: 401, body: { message: "Authentication required" } });
    await expect(accountDeletionStatusAction()).resolves.toEqual({
      status: "deleted",
    });
    expect(deletedCookies().sort()).toEqual(["session", "session-expires"]);
    cookieStore.delete.mockClear();

    stubFetch({ status: 200, body: ME });
    await expect(accountDeletionStatusAction()).resolves.toEqual({
      status: "exists",
    });

    stubFetch(new TypeError("fetch failed"));
    await expect(accountDeletionStatusAction()).resolves.toEqual({
      status: "unknown",
    });

    stubFetch({ status: 502 });
    await expect(accountDeletionStatusAction()).resolves.toEqual({
      status: "unknown",
    });
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("no session cookie any more (an earlier answer deleted it) is deleted", async () => {
    cookieStore.get.mockReturnValue(undefined);

    const fetchMock = stubFetch();

    await expect(accountDeletionStatusAction()).resolves.toEqual({
      status: "deleted",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("accountDeletionSummaryAction", () => {
  it("reads GET /account/deletion-summary and checks the answer", async () => {
    const summary = { documents: 3, sharedDocuments: 1, people: 2, spaces: 1 };
    const fetchMock = stubFetch({ status: 200, body: summary });

    await expect(accountDeletionSummaryAction()).resolves.toEqual({
      status: "success",
      data: summary,
    });
    expect(calledPaths(fetchMock)).toEqual(["GET /account/deletion-summary"]);

    stubFetch({ status: 200, body: { ...summary, hash: "x" } });
    await expect(accountDeletionSummaryAction()).resolves.toEqual(
      expect.objectContaining({ status: "error", reason: "error" }),
    );
  });
});
