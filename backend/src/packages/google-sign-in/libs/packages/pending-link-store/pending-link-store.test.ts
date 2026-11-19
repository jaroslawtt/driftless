import { describe, expect, test } from "bun:test";
import { PendingLinkStore } from "./pending-link-store";
import { token } from "~/libs/packages/token/token";

const link = (subject: string, kind: "settings" | "sign-in" = "sign-in") => {
  return kind === "sign-in"
    ? { accountId: "account", email: "a@example.com", kind, subject }
    : { email: "a@example.com", kind, subject, userId: "user" };
};

const createStore = (
  overrides: { max?: number; now?: () => number } = {},
): PendingLinkStore => {
  return new PendingLinkStore({ token, ...overrides });
};

describe("PendingLinkStore", () => {
  test("issues a 43-character token that peek reads and take spends once", () => {
    const store = createStore();
    const issued = store.issue(link("s1"));

    expect(issued).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(store.peek(issued)).toEqual(link("s1"));
    expect(store.peek(issued)).toEqual(link("s1"));
    expect(store.take(issued)).toEqual(link("s1"));
    expect(store.take(issued)).toBeNull();
    expect(store.peek(issued)).toBeNull();
  });

  test("knows nothing of an unknown token", () => {
    const store = createStore();

    expect(store.peek("x".repeat(43))).toBeNull();
    expect(store.take("x".repeat(43))).toBeNull();
  });

  test("lives ten minutes", () => {
    let now = 1_000_000;
    const store = createStore({ now: () => now });
    const peeked = store.issue(link("s1"));
    const taken = store.issue(link("s2"));

    now += 10 * 60 * 1000 - 1;

    expect(store.peek(peeked)).not.toBeNull();

    now += 1;

    expect(store.peek(peeked)).toBeNull();
    expect(store.take(taken)).toBeNull();
  });

  test("keeps one entry per kind and subject: a new one pushes out the older", () => {
    const store = createStore();
    const first = store.issue(link("s1"));
    const settings = store.issue(link("s1", "settings"));
    const second = store.issue(link("s1"));

    expect(store.peek(first)).toBeNull();
    expect(store.peek(second)).not.toBeNull();
    expect(store.peek(settings)).not.toBeNull();
  });

  test("drops the oldest entries past the limit", () => {
    const store = createStore({ max: 3 });
    const issued = ["a", "b", "c", "d"].map((subject) =>
      store.issue(link(subject)),
    );

    expect(issued.map((one) => store.peek(one) !== null)).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  test("does not hold the raw token", () => {
    const store = createStore();
    const issued = store.issue(link("s1"));
    const { entries } = store as unknown as { entries: Map<string, unknown> };

    expect(JSON.stringify([...entries.keys()])).not.toContain(issued);
  });
});
