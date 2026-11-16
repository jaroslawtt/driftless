import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentMemberDeleteAction } from "./document-member-delete.action";
import { documentMemberUpdateAction } from "./document-member-update.action";
import { documentSharingGetAction } from "./document-sharing-get.action";
import { shareLinkDeleteAction } from "./share-link-delete.action";
import { shareLinkRegenerateAction } from "./share-link-regenerate.action";
import { shareLinkUpdateAction } from "./share-link-update.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const SESSION_TOKEN = "raw-session-token";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const USER_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const LINK_TOKEN = "share-link-token-".padEnd(43, "x");
const API = "http://localhost:3001";
const GENERIC = "Something went wrong. Please try again.";

const MEMBER = {
  userId: USER_ID,
  email: "ada@example.com",
  role: "viewer",
  directRole: "viewer",
  space: null,
  joinedAt: "2026-09-25T10:00:00.000Z",
};

const stubFetch = (
  status: number,
  body?: unknown,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(
      body === undefined
        ? new Response(null, { status })
        : Response.json(body, { status }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const getRequest = (
  fetchMock: ReturnType<typeof vi.fn>,
): { url: string; method: string | undefined; body: unknown } => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

  return {
    url,
    method: init.method,
    body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
  };
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: SESSION_TOKEN } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// Каждое действие диалога Share: куда и с чем идёт запрос, что уходит в
// браузер.
const CASES = [
  {
    name: "documentSharingGetAction",
    call: (): Promise<unknown> => documentSharingGetAction(DOCUMENT_ID),
    request: { url: `/documents/${DOCUMENT_ID}/sharing`, method: "GET" },
    answer: { link: { token: LINK_TOKEN, role: "viewer" }, members: [MEMBER] },
    // Когда участник присоединился, браузеру не нужно.
    data: {
      link: { token: LINK_TOKEN, role: "viewer" },
      members: [
        {
          userId: USER_ID,
          email: "ada@example.com",
          role: "viewer",
          directRole: "viewer",
          space: null,
        },
      ],
    },
  },
  {
    name: "shareLinkUpdateAction",
    call: (): Promise<unknown> =>
      shareLinkUpdateAction(DOCUMENT_ID, { role: "editor" }),
    request: {
      url: `/documents/${DOCUMENT_ID}/share-link`,
      method: "PUT",
      body: { role: "editor" },
    },
    answer: { token: LINK_TOKEN, role: "editor" },
    data: { token: LINK_TOKEN, role: "editor" },
  },
  {
    name: "shareLinkRegenerateAction",
    call: (): Promise<unknown> => shareLinkRegenerateAction(DOCUMENT_ID),
    request: {
      url: `/documents/${DOCUMENT_ID}/share-link/regenerate`,
      method: "POST",
    },
    answer: { token: LINK_TOKEN, role: "viewer" },
    data: { token: LINK_TOKEN, role: "viewer" },
  },
  {
    name: "shareLinkDeleteAction",
    call: (): Promise<unknown> => shareLinkDeleteAction(DOCUMENT_ID),
    request: { url: `/documents/${DOCUMENT_ID}/share-link`, method: "DELETE" },
    answer: undefined,
    data: null,
  },
  {
    name: "documentMemberUpdateAction",
    call: (): Promise<unknown> =>
      documentMemberUpdateAction(DOCUMENT_ID, USER_ID, { role: "editor" }),
    request: {
      url: `/documents/${DOCUMENT_ID}/members/${USER_ID}`,
      method: "PATCH",
      body: { role: "editor" },
    },
    answer: { ...MEMBER, role: "editor" },
    data: {
      userId: USER_ID,
      email: "ada@example.com",
      role: "editor",
      directRole: "viewer",
      space: null,
    },
  },
  {
    name: "documentMemberDeleteAction",
    call: (): Promise<unknown> =>
      documentMemberDeleteAction(DOCUMENT_ID, USER_ID),
    request: {
      url: `/documents/${DOCUMENT_ID}/members/${USER_ID}`,
      method: "DELETE",
    },
    answer: undefined,
    data: null,
  },
] as const;

describe.each(CASES)("$name", ({ call, request, answer, data }) => {
  it("запрос с сессией, ответ по схеме — в браузер только нужные поля", async () => {
    const fetchMock = stubFetch(answer === undefined ? 204 : 200, answer);

    expect(await call()).toEqual({ status: "success", data });

    const sent = getRequest(fetchMock);

    expect(sent.url).toBe(`${API}${request.url}`);
    expect(sent.method).toBe(request.method);
    expect(sent.body).toEqual("body" in request ? request.body : undefined);
    expect(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers,
    ).toMatchObject({ authorization: `Bearer ${SESSION_TOKEN}` });
  });

  it("ответ не по схеме — ошибка, а не данные", async () => {
    stubFetch(200, { unexpected: true });

    expect(await call()).toEqual({ status: "error", message: GENERIC });
  });

  it("ошибка backend — его сообщение", async () => {
    stubFetch(403, {
      message: "You do not have permission to do this with the document",
    });

    expect(await call()).toEqual({
      status: "error",
      message: "You do not have permission to do this with the document",
    });
  });

  it("401 — на /session-expired с документом в next", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(call()).rejects.toThrow(
      `NEXT_REDIRECT /session-expired?next=%2Fdocuments%2F${DOCUMENT_ID}`,
    );
  });
});

describe("проверка того, что пришло из браузера", () => {
  it.each([
    [
      "id документа не UUID",
      (): Promise<unknown> => documentSharingGetAction("../users"),
    ],
    [
      "id участника не UUID",
      (): Promise<unknown> =>
        documentMemberDeleteAction(DOCUMENT_ID, "../../share-link"),
    ],
    [
      "id участника пустой",
      (): Promise<unknown> =>
        documentMemberUpdateAction(DOCUMENT_ID, "", { role: "viewer" }),
    ],
    [
      "роль ссылки не из списка",
      (): Promise<unknown> =>
        shareLinkUpdateAction(DOCUMENT_ID, {
          role: "owner" as "viewer",
        }),
    ],
    [
      "роль участника не из списка",
      (): Promise<unknown> =>
        documentMemberUpdateAction(DOCUMENT_ID, USER_ID, {
          role: "admin" as "editor",
        }),
    ],
  ])("%s — ошибка, backend не спрашивается", async (_case, call) => {
    const fetchMock = stubFetch(200, {});

    expect(await call()).toEqual({ status: "error", message: GENERIC });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
