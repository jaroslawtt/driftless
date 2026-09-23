import { describe, expect, test } from "bun:test";
import { isTestDatabaseUrl } from "./is-test-database-url.helper";

describe("isTestDatabaseUrl", () => {
  test("accepts a database whose name ends with _test", () => {
    expect(
      isTestDatabaseUrl("postgres://u:p@localhost:5432/driftless_test"),
    ).toBe(true);
  });

  test("rejects the working database", () => {
    expect(isTestDatabaseUrl("postgres://u:p@localhost:5432/driftless")).toBe(
      false,
    );
  });

  test("rejects a URL where _test is only in the host or user", () => {
    expect(
      isTestDatabaseUrl("postgres://u_test:p@db_test:5432/driftless"),
    ).toBe(false);
  });

  test("rejects a URL with no database name", () => {
    expect(isTestDatabaseUrl("postgres://u:p@localhost:5432")).toBe(false);
    expect(isTestDatabaseUrl("postgres://u:p@localhost:5432/_test")).toBe(
      false,
    );
  });

  test("rejects a string that is not a URL", () => {
    expect(isTestDatabaseUrl("driftless_test")).toBe(false);
    expect(isTestDatabaseUrl("")).toBe(false);
  });
});
