import { createHash } from "node:crypto";
import { afterEach, describe, expect, mock, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { AuthService } from "./auth.service";
import { DUMMY_PASSWORD_HASH } from "./libs/constants/constants";
import { InvalidCredentialsError } from "./libs/exceptions/exceptions";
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
// The same for the one 401 of sign-in and the one 401 of the session check.
const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password";
const UNAUTHORIZED_MESSAGE = "Authentication required";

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

const postSignIn = async (body: unknown): Promise<Response> => {
  return await serverApp.app.request("/auth/sign-in", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
};

const bearer = (token: string): Record<string, string> => {
  return { authorization: `Bearer ${token}` };
};

const getMe = async (
  headers: Record<string, string> = {},
): Promise<Response> => {
  return await serverApp.app.request("/auth/me", { headers });
};

const postSignOut = async (
  headers: Record<string, string> = {},
): Promise<Response> => {
  return await serverApp.app.request("/auth/sign-out", {
    method: "POST",
    headers,
  });
};

const sessionRowsOf = async (
  userId: string,
): Promise<{ expiresAt: Date; id: string; tokenHash: string }[]> => {
  return await database.client
    .select({
      expiresAt: sessionModel.expiresAt,
      id: sessionModel.id,
      tokenHash: sessionModel.tokenHash,
    })
    .from(sessionModel)
    .where(eq(sessionModel.userId, userId));
};

const sha256 = (value: string): string => {
  return createHash("sha256").update(value).digest("hex");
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
        findValid: (token) => sessionService.findValid(token),
        revoke: (token) => sessionService.revoke(token),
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

describe("POST /auth/sign-in", () => {
  test("200: returns the user and opens a new session", async () => {
    const email = uniqueEmail();
    const signedUp = await signUp(email);

    const response = await postSignIn({
      email: email.toUpperCase(),
      password: "lovelace1",
    });
    const body = (await response.json()) as SignUpResponse;

    expect(response.status).toBe(200);
    expect(body.user).toEqual(signedUp.user);
    expect(Object.keys(body.user)).not.toContain("passwordHash");
    expect(body.session.token).not.toBe(signedUp.session.token);

    const rows = await sessionRowsOf(signedUp.user.id);
    expect(rows).toHaveLength(2);
    const opened = rows.find(
      (row) => row.tokenHash === sha256(body.session.token),
    );
    expect(opened?.expiresAt.toISOString()).toBe(body.session.expiresAt);
  });

  test("401: a wrong password and an unknown email get the same answer", async () => {
    const email = uniqueEmail();
    const { user } = await signUp(email);

    const wrongPassword = await postSignIn({ email, password: "wrong-pass1" });
    const unknownEmail = await postSignIn({
      email: uniqueEmail(),
      password: "lovelace1",
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.headers.get("content-type")).toBe(
      unknownEmail.headers.get("content-type"),
    );
    const wrongPasswordBody = await wrongPassword.text();
    expect(await unknownEmail.text()).toBe(wrongPasswordBody);
    expect(JSON.parse(wrongPasswordBody)).toEqual({
      message: INVALID_CREDENTIALS_MESSAGE,
    });
    expect(await sessionRowsOf(user.id)).toHaveLength(1);
  });

  test("422: an invalid body", async () => {
    const response = await postSignIn({ email: "not-an-email", password: "" });

    expect(response.status).toBe(422);
  });
});

describe("AuthService.signIn", () => {
  test("an unknown email still runs verify, against the dummy hash", async () => {
    const verify = mock(() => Promise.resolve(false));
    const create = mock(() => Promise.reject(new Error("must not be called")));
    const authService = new AuthService({
      database,
      encrypt: { hash: (password) => encrypt.hash(password), verify },
      sessionService: { create, findValid: create, revoke: create },
      userRepository: {
        create,
        findByEmail: () => Promise.resolve(null),
        find: () => Promise.resolve(null),
      },
    });

    const error = await authService
      .signIn({ email: uniqueEmail(), password: "lovelace1" })
      .then(
        () => null,
        (rejection: unknown) => rejection,
      );

    expect(error).toBeInstanceOf(InvalidCredentialsError);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith({
      hash: DUMMY_PASSWORD_HASH,
      password: "lovelace1",
    });
    expect(create).not.toHaveBeenCalled();
  });

  // Equal timing needs equal work: the dummy hash must cost what a stored hash
  // costs. If Bun changes its argon2id defaults, this fails and the constant
  // has to be regenerated.
  test("the dummy hash has the algorithm and cost of a fresh hash", async () => {
    const fresh = await encrypt.hash("lovelace1");
    const header = (hash: string): string[] => hash.split("$").slice(0, 4);

    expect(header(DUMMY_PASSWORD_HASH)).toEqual(header(fresh));
    expect(
      await encrypt.verify({
        hash: DUMMY_PASSWORD_HASH,
        password: "lovelace1",
      }),
    ).toBe(false);
  });
});

describe("GET /auth/me", () => {
  test("200: returns the session's user without the password hash", async () => {
    const { session, user } = await signUp(uniqueEmail());

    const response = await getMe(bearer(session.token));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user,
      session: { expiresAt: session.expiresAt },
    });
  });

  test("200: the expiry is the stored one and carries no token", async () => {
    const { session, user } = await signUp(uniqueEmail());
    const [row] = await sessionRowsOf(user.id);

    const body = (await (await getMe(bearer(session.token))).json()) as {
      session: Record<string, unknown>;
    };

    expect(body.session).toEqual({ expiresAt: row?.expiresAt.toISOString() });
    expect(JSON.stringify(body)).not.toContain(session.token);
  });

  test("401: an expired session", async () => {
    const { session, user } = await signUp(uniqueEmail());
    await database.client
      .update(sessionModel)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessionModel.userId, user.id));

    const response = await getMe(bearer(session.token));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: UNAUTHORIZED_MESSAGE });
  });

  test("401: a revoked session", async () => {
    const { session } = await signUp(uniqueEmail());
    expect(await sessionService.revoke(session.token)).toBe(true);

    const response = await getMe(bearer(session.token));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: UNAUTHORIZED_MESSAGE });
  });

  test("401: no Authorization header", async () => {
    const response = await getMe();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: UNAUTHORIZED_MESSAGE });
  });

  test("401: a malformed Authorization header, even with a valid token", async () => {
    const { session } = await signUp(uniqueEmail());
    const malformed = [
      session.token,
      `Basic ${session.token}`,
      "Bearer",
      "Bearer ",
      `Bearer ${session.token} extra`,
      `Bearer${session.token}`,
      `Bearer  ${session.token}`,
      `Bearer ${session.token}, Bearer ${session.token}`,
    ];

    for (const authorization of malformed) {
      const response = await getMe({ authorization });

      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect(await response.json()).toEqual({ message: UNAUTHORIZED_MESSAGE });
    }
  });

  // RFC 9110: the scheme name is case-insensitive.
  test("200: the scheme name in another case", async () => {
    const { session } = await signUp(uniqueEmail());

    const response = await getMe({ authorization: `bearer ${session.token}` });

    expect(response.status).toBe(200);
  });

  // RFC 6750 §3: a 401 for a protected resource names the scheme to use.
  test("401: the answer carries WWW-Authenticate: Bearer", async () => {
    const response = await getMe();

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
  });

  test("401: a token that was never issued", async () => {
    const response = await getMe(bearer("never-issued-token"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: UNAUTHORIZED_MESSAGE });
  });
});

describe("POST /auth/sign-out", () => {
  test("204: deletes only the current session; the token then gets 401", async () => {
    const email = uniqueEmail();
    const { session, user } = await signUp(email);
    const signIn = await postSignIn({ email, password: "lovelace1" });
    const other = (await signIn.json()) as SignUpResponse;

    const response = await postSignOut(bearer(session.token));

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    const rows = await sessionRowsOf(user.id);
    expect(rows.map((row) => row.tokenHash)).toEqual([
      sha256(other.session.token),
    ]);
    expect((await getMe(bearer(session.token))).status).toBe(401);
    expect((await getMe(bearer(other.session.token))).status).toBe(200);
  });

  test("401: without a session, and nothing is deleted", async () => {
    const { user } = await signUp(uniqueEmail());

    const response = await postSignOut();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: UNAUTHORIZED_MESSAGE });
    expect(await sessionRowsOf(user.id)).toHaveLength(1);
  });
});
