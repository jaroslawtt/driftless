import { describe, expect, test } from "bun:test";
import { parse } from "./config.package";

const DATABASE_URL = "postgres://driftless:driftless@localhost:5432/driftless";

describe("config parse", () => {
  test("rejects an environment without DATABASE_URL", () => {
    const result = parse({ PORT: "3001" });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.message).toContain("DATABASE_URL");
    }
  });

  test("rejects a DATABASE_URL that is not a postgres URL", () => {
    const result = parse({ DATABASE_URL: "mysql://localhost/driftless" });

    expect(result.success).toBe(false);
  });

  test("rejects a PORT that is not a number", () => {
    const result = parse({ DATABASE_URL, PORT: "three thousand" });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.message).toContain("PORT");
    }
  });

  test("defaults PORT to 3001 when it is not set", () => {
    const result = parse({ DATABASE_URL });

    expect(result).toEqual({
      success: true,
      config: { app: { port: 3001 }, database: { url: DATABASE_URL } },
    });
  });

  test("reads PORT and DATABASE_URL from the environment", () => {
    const result = parse({ DATABASE_URL, PORT: "4010" });

    expect(result).toEqual({
      success: true,
      config: { app: { port: 4010 }, database: { url: DATABASE_URL } },
    });
  });
});
