import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";

const ORIGIN = "http://localhost:3000";

const getLocation = (path: string, cookie?: string): null | string => {
  const request = new NextRequest(
    `${ORIGIN}${path}`,
    cookie === undefined ? {} : { headers: { cookie } },
  );

  return proxy(request).headers.get("location");
};

describe("proxy", () => {
  it("без сессии уводит на вход с путём и строкой запроса в next", () => {
    expect(getLocation("/share/abc?x=1")).toBe(
      `${ORIGIN}/sign-in?next=%2Fshare%2Fabc%3Fx%3D1`,
    );
  });

  it("с cookie сессии пропускает ссылку дальше", () => {
    expect(getLocation("/share/abc", "session=token")).toBeNull();
  });

  it("вошедшего со страницы входа уводит на главную, next не читая", () => {
    expect(getLocation("/sign-in?next=%2Fshare%2Fabc", "session=token")).toBe(
      `${ORIGIN}/`,
    );
  });
});
