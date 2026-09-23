import { describe, expect, test } from "bun:test";
import { toSafeLogEntry } from "./to-safe-log-entry.helper";

describe("toSafeLogEntry", () => {
  test("keeps the name, SQLSTATE and constraint of a query error, nothing else", () => {
    const cause = Object.assign(new Error("duplicate key ada@example.com"), {
      code: "23505",
      constraint_name: "users_email_unique",
      detail: "Key (email)=(ada@example.com) already exists.",
    });
    const error = Object.assign(
      new Error(
        "Failed query: insert ... params: ada@example.com,$argon2id$x",
        {
          cause,
        },
      ),
      { name: "DrizzleQueryError", params: ["ada@example.com", "$argon2id$x"] },
    );

    expect(toSafeLogEntry(error)).toEqual({
      name: "DrizzleQueryError",
      code: "23505",
      constraint: "users_email_unique",
    });
  });

  test("a subclass that keeps name 'Error' is named by its class", () => {
    class QueryFailure extends Error {}

    expect(toSafeLogEntry(new QueryFailure("secret"))).toEqual({
      name: "QueryFailure",
    });
  });

  test("a plain Error yields only its name", () => {
    expect(toSafeLogEntry(new TypeError("secret"))).toEqual({
      name: "TypeError",
    });
  });

  test("a thrown non-Error yields only its type", () => {
    expect(toSafeLogEntry("secret")).toEqual({ name: "string" });
  });
});
