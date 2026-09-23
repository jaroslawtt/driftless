import { describe, expect, test } from "bun:test";
import { parse } from "./config.package";

const DATABASE_URL = "postgres://driftless:driftless@localhost:5432/driftless";

const expectRejected = (
  result: ReturnType<typeof parse>,
  variable: string,
): void => {
  expect(result.success).toBe(false);

  if (!result.success) {
    expect(result.message).toContain(variable);
  }
};

const expectPort = (result: ReturnType<typeof parse>, port: number): void => {
  expect(result).toEqual({
    success: true,
    config: { app: { port }, database: { url: DATABASE_URL } },
  });
};

describe("config parse", () => {
  test("rejects an environment without DATABASE_URL", () => {
    expectRejected(parse({ PORT: "3001" }), "DATABASE_URL");
  });

  test("rejects a DATABASE_URL that is not a postgres URL", () => {
    expectRejected(
      parse({ DATABASE_URL: "mysql://localhost/driftless" }),
      "DATABASE_URL",
    );
  });

  test("rejects a DATABASE_URL without a host", () => {
    expectRejected(parse({ DATABASE_URL: "postgres://" }), "DATABASE_URL");
    expectRejected(parse({ DATABASE_URL: "postgres:x" }), "DATABASE_URL");
  });

  test("accepts the postgresql:// scheme", () => {
    const url = "postgresql://driftless:driftless@localhost:5432/driftless";

    expect(parse({ DATABASE_URL: url })).toEqual({
      success: true,
      config: { app: { port: 3001 }, database: { url } },
    });
  });

  test("rejects a PORT that is not a whole number", () => {
    for (const port of ["three thousand", "0x10", "1e3", "30.5", "-1"]) {
      expectRejected(parse({ DATABASE_URL, PORT: port }), "PORT");
    }
  });

  test("rejects a PORT outside 1-65535", () => {
    expectRejected(parse({ DATABASE_URL, PORT: "0" }), "PORT");
    expectRejected(parse({ DATABASE_URL, PORT: "65536" }), "PORT");
  });

  test("defaults PORT to 3001 when it is not set or empty", () => {
    expectPort(parse({ DATABASE_URL }), 3001);
    expectPort(parse({ DATABASE_URL, PORT: "" }), 3001);
  });

  test("reads PORT and DATABASE_URL from the environment", () => {
    expectPort(parse({ DATABASE_URL, PORT: "4010" }), 4010);
    expectPort(parse({ DATABASE_URL, PORT: "65535" }), 65_535);
  });
});
