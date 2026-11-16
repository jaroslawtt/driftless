import { afterEach, describe, expect, it, vi } from "vitest";
import { requestApi } from "./api.package";

const stubFetch = (response: Response): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() => Promise.resolve(response));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const getRequestInit = (fetchMock: ReturnType<typeof vi.fn>): RequestInit => {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];

  return init;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestApi", () => {
  it("шлёт POST с JSON-телом и отдаёт разобранный ответ с кодом", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }, { status: 201 }));

    const result = await requestApi("/auth/sign-in", {
      method: "POST",
      body: { email: "ada@example.com" },
    });

    expect(result).toEqual({
      status: "success",
      statusCode: 201,
      data: { ok: true },
    });
    const init = getRequestInit(fetchMock);

    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ email: "ada@example.com" }));
    expect(new Headers(init.headers).get("content-type")).toBe(
      "application/json",
    );
  });

  it("GET уходит без тела и без content-type, но с переданными заголовками", async () => {
    const fetchMock = stubFetch(Response.json({ user: null }));

    await requestApi("/auth/me", {
      method: "GET",
      headers: { authorization: "Bearer token" },
    });

    const init = getRequestInit(fetchMock);
    const headers = new Headers(init.headers);

    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(headers.get("content-type")).toBeNull();
    expect(headers.get("authorization")).toBe("Bearer token");
  });

  it("на 204 не разбирает тело как JSON и отдаёт data: null", async () => {
    const response = new Response(null, { status: 204 });
    const json = vi.spyOn(response, "json");

    stubFetch(response);

    const result = await requestApi("/auth/sign-out", { method: "POST" });

    expect(result).toEqual({ status: "success", statusCode: 204, data: null });
    expect(json).not.toHaveBeenCalled();
  });

  it("ошибку backend отдаёт с его сообщением и кодом", async () => {
    stubFetch(Response.json({ message: "Nope" }, { status: 401 }));

    const result = await requestApi("/auth/me", { method: "GET" });

    expect(result).toEqual({
      status: "error",
      statusCode: 401,
      message: "Nope",
    });
  });

  it("a 429 carries the seconds of its Retry-After, and only a whole number", async () => {
    stubFetch(
      Response.json(
        { message: "Slow down" },
        { status: 429, headers: { "Retry-After": "2" } },
      ),
    );

    await expect(
      requestApi("/notifications", { method: "GET" }),
    ).resolves.toEqual({
      status: "error",
      statusCode: 429,
      message: "Slow down",
      retryAfterSeconds: 2,
    });

    stubFetch(
      Response.json(
        { message: "Slow down" },
        {
          status: 429,
          headers: { "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT" },
        },
      ),
    );

    await expect(
      requestApi("/notifications", { method: "GET" }),
    ).resolves.toEqual({
      status: "error",
      statusCode: 429,
      message: "Slow down",
    });
  });

  it("ошибку без JSON-тела отдаёт с общим сообщением", async () => {
    stubFetch(new Response("Internal Server Error", { status: 500 }));

    const result = await requestApi("/auth/me", { method: "GET" });

    expect(result).toEqual({
      status: "error",
      statusCode: 500,
      message: "Something went wrong. Please try again.",
    });
  });

  it("успешный ответ, который не JSON, — общая ошибка", async () => {
    stubFetch(new Response("<html>", { status: 200 }));

    const result = await requestApi("/auth/me", { method: "GET" });

    expect(result).toEqual({
      status: "error",
      statusCode: 200,
      message: "Something went wrong. Please try again.",
    });
  });

  it("сетевой сбой — общая ошибка без кода", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    const result = await requestApi("/auth/me", { method: "GET" });

    expect(result).toEqual({
      status: "error",
      statusCode: null,
      message: "Something went wrong. Please try again.",
    });
  });
});
