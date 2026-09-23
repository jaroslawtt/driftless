import { createHash } from "node:crypto";
import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { AuthService } from "./auth.service";
import { database } from "~/libs/packages/database/database";
import { encrypt } from "~/libs/packages/encrypt/encrypt";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { sessionModel } from "~/packages/sessions/session.model";
import { sessionService } from "~/packages/sessions/sessions";
import { userModel } from "~/packages/users/user.model";
import { UserEmailTakenError, userRepository } from "~/packages/users/users";

// The 409 text is a contract with the frontend, which shows it as is: written
// as a literal so a silent change of UserValidationMessage fails here.
const EMAIL_TAKEN_MESSAGE = "An account with this email already exists";

// driftless_test is shared by every worktree: each test signs up a random
// address and afterEach deletes only the users it created, by id. Sessions go
// with them through ON DELETE CASCADE.
const createdIds: string[] = [];

type SignUpResponse = {
  session: { expiresAt: string; token: string };
  user: { email: string; fullName: string; id: string };
};

const uniqueEmail = (): string => {
  return `sign-up-${crypto.randomUUID()}@example.com`;
};

const signUpBody = (email: string): Record<string, unknown> => {
  return {
    fullName: "Ada Lovelace",
    email,
    password: "lovelace1",
    hasAcceptedTerms: true,
  };
};

const postSignUp = async (body: unknown): Promise<Response> => {
  return await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
};

const signUp = async (email: string): Promise<SignUpResponse> => {
  const response = await postSignUp(signUpBody(email));
  const body = (await response.json()) as SignUpResponse;
  createdIds.push(body.user.id);
  expect(response.status).toBe(200);

  return body;
};

// Rows a failed sign-up must not leave behind; any it did leave are queued
// for cleanup before the assertion runs.
const userIdsByEmail = async (email: string): Promise<string[]> => {
  const rows = await database.client
    .select({ id: userModel.id })
    .from(userModel)
    .where(eq(userModel.email, email.toLowerCase()));
  const ids = rows.map((row) => row.id);
  createdIds.push(...ids);

  return ids;
};

afterEach(async () => {
  const ids = createdIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

describe("POST /auth/sign-up", () => {
  test("200: creates the user and a session and returns both", async () => {
    const email = uniqueEmail();

    const body = await signUp(email);

    expect(body.user).toEqual({
      id: expect.any(String),
      email,
      fullName: "Ada Lovelace",
    });
    expect(Object.keys(body.user)).not.toContain("passwordHash");

    const [user] = await database.client
      .select()
      .from(userModel)
      .where(eq(userModel.id, body.user.id));
    expect(user?.email).toBe(email);
    expect(user?.passwordHash).not.toBe("lovelace1");

    const sessions = await database.client
      .select()
      .from(sessionModel)
      .where(eq(sessionModel.userId, body.user.id));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.expiresAt.toISOString()).toBe(body.session.expiresAt);

    const lifetimeInDays =
      (Date.parse(body.session.expiresAt) - Date.now()) / 86_400_000;
    expect(lifetimeInDays).toBeGreaterThan(29.9);
    expect(lifetimeInDays).toBeLessThanOrEqual(30);
  });

  test("sessions.token_hash holds the SHA-256 of the token, never the token", async () => {
    const { session, user } = await signUp(uniqueEmail());

    const [row] = await database.client
      .select({ tokenHash: sessionModel.tokenHash })
      .from(sessionModel)
      .where(eq(sessionModel.userId, user.id));

    expect(session.token).not.toBe("");
    expect(row?.tokenHash).not.toBe(session.token);
    expect(row?.tokenHash).toBe(
      createHash("sha256").update(session.token).digest("hex"),
    );

    const plain = await database.client
      .select({ id: sessionModel.id })
      .from(sessionModel)
      .where(eq(sessionModel.tokenHash, session.token));
    expect(plain).toHaveLength(0);
  });

  test("409: the same email in another case is taken", async () => {
    const email = uniqueEmail();
    await signUp(email);

    const response = await postSignUp(signUpBody(email.toUpperCase()));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ message: EMAIL_TAKEN_MESSAGE });
    expect(await userIdsByEmail(email)).toHaveLength(1);
  });

  test("422: an invalid body creates nothing", async () => {
    const email = uniqueEmail();

    const response = await postSignUp({ ...signUpBody(email), password: "x" });

    expect(response.status).toBe(422);
    expect(await userIdsByEmail(email)).toHaveLength(0);
  });

  test("422: a full name with U+0000 never reaches the database", async () => {
    const email = uniqueEmail();

    const response = await postSignUp({
      ...signUpBody(email),
      fullName: "Ada\u0000Lovelace",
    });

    expect(response.status).toBe(422);
    expect(await userIdsByEmail(email)).toHaveLength(0);
  });

  test("422: a body that is not JSON", async () => {
    const response = await serverApp.app.request("/auth/sign-up", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });

    expect(response.status).toBe(422);
  });
});

describe("AuthService.signUp", () => {
  test("a taken email rejects with the domain UserEmailTakenError", async () => {
    const email = uniqueEmail();
    await signUp(email);
    const authService = new AuthService({
      database,
      encrypt,
      sessionService,
      userRepository,
    });

    const error = await authService
      .signUp({
        fullName: "Ada Lovelace",
        email: email.toUpperCase(),
        password: "lovelace1",
        hasAcceptedTerms: true,
      })
      .then(
        () => null,
        (rejection: unknown) => rejection,
      );

    expect(error).toBeInstanceOf(UserEmailTakenError);
  });

  test("rolls the user back when the session cannot be created", async () => {
    const email = uniqueEmail();
    const failure = new Error("session insert failed");
    const authService = new AuthService({
      database,
      encrypt,
      sessionService: {
        create: () => Promise.reject(failure),
      },
      userRepository,
    });

    const error = await authService
      .signUp({
        fullName: "Ada Lovelace",
        email,
        password: "lovelace1",
        hasAcceptedTerms: true,
      })
      .then(
        () => null,
        (rejection: unknown) => rejection,
      );

    expect(error).toBe(failure);
    expect(await userIdsByEmail(email)).toHaveLength(0);
  });
});
