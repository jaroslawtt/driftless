import {
  type AccountEmailChangeRequestDto,
  type AccountPasswordChangeRequestDto,
  type AccountProfileUpdateRequestDto,
  type AccountSessionDto,
} from "@shared/index";
import { AccountLimit, type AccountLimits } from "./libs/constants/constants";
import {
  SameEmailError,
  WrongPasswordError,
} from "./libs/exceptions/exceptions";
import { getEmailChangedMail } from "./libs/helpers/helpers";
import { notifyDetached } from "~/libs/helpers/helpers";
import { type Database } from "~/libs/packages/database/database";
import { type Encrypt } from "~/libs/packages/encrypt/encrypt";
import { type IMailer } from "~/libs/packages/mailer/mailer";
import {
  RateLimitedError,
  RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import {
  getPasswordChangedMail,
  type PasswordResetService,
} from "~/packages/password-reset/password-reset";
import { type SessionService } from "~/packages/sessions/sessions";
import {
  normalizeEmail,
  type UserObject,
  type UserRepository,
} from "~/packages/users/users";

type Constructor = {
  database: Pick<Database, "transaction">;
  encrypt: Pick<Encrypt, "hash" | "verify">;
  limits?: AccountLimits;
  mailer: IMailer;
  now?: () => number;
  passwordResetService: Pick<PasswordResetService, "revokeAllOfUser">;
  sessionService: Pick<
    SessionService,
    "announceRevoked" | "listOfUser" | "revokeOfUser" | "revokeOthersOfUser"
  >;
  userRepository: Pick<
    UserRepository,
    "find" | "updateEmail" | "updateFullName" | "updatePasswordHash"
  >;
};

// Who is asking: the user and the session of the request (sessionPlugin).
type Caller = {
  sessionId: string;
  userId: string;
};

// The caller's own account (ADR-0024, decisions 5-8): the name, the email,
// the password and the sessions. Every method acts only on the caller's rows.
class AccountService {
  private readonly database: Constructor["database"];

  private readonly encrypt: Constructor["encrypt"];

  private readonly mailer: IMailer;

  private readonly passwordLimiter: RateLimiter;

  private readonly passwordResetService: Constructor["passwordResetService"];

  private readonly profileLimiter: RateLimiter;

  private readonly sessionService: Constructor["sessionService"];

  private readonly userRepository: Constructor["userRepository"];

  public constructor({
    database,
    encrypt,
    limits = AccountLimit,
    mailer,
    now = Date.now,
    passwordResetService,
    sessionService,
    userRepository,
  }: Constructor) {
    this.database = database;
    this.encrypt = encrypt;
    this.mailer = mailer;
    this.passwordResetService = passwordResetService;
    this.sessionService = sessionService;
    this.userRepository = userRepository;
    this.passwordLimiter = new RateLimiter({ ...limits.PASSWORD, now });
    this.profileLimiter = new RateLimiter({ ...limits.PROFILE, now });
  }

  // Sets a new password once the current one is checked; then, in one
  // transaction, deletes the user's reset tokens and every session but this
  // one. After the commit the ended sessions' connections close (4401) and a
  // "password changed" mail goes to the account, never awaited. Rejects with
  // RateLimitedError (5 in 15 minutes per user, wrong guesses included) and
  // WrongPasswordError, both before anything is written.
  public async changePassword(
    { sessionId, userId }: Caller,
    { currentPassword, newPassword }: AccountPasswordChangeRequestDto,
  ): Promise<void> {
    if (!this.passwordLimiter.take(userId)) {
      throw new RateLimitedError(this.passwordLimiter.retryAfterSeconds);
    }

    const user = await this.userRepository.find(userId);

    // The session was valid a moment ago; a user deleted since is no
    // account to change.
    if (user === null) {
      throw new WrongPasswordError();
    }

    const isCurrentValid = await this.encrypt.verify({
      hash: user.getPasswordHash(),
      password: currentPassword,
    });

    if (!isCurrentValid) {
      throw new WrongPasswordError();
    }

    // Hashed before the transaction opens: argon2id would hold a connection.
    const passwordHash = await this.encrypt.hash(newPassword);
    const { email, tokenHashes } = await this.database.transaction(
      async (executor) => {
        const updated = await this.userRepository.updatePasswordHash(
          { id: userId, passwordHash },
          executor,
        );

        if (updated === null) {
          throw new WrongPasswordError();
        }

        await this.passwordResetService.revokeAllOfUser(userId, executor);

        const others = await this.sessionService.revokeOthersOfUser(
          { currentSessionId: sessionId, userId },
          executor,
        );

        return {
          email: updated.toObject().email,
          tokenHashes: others.tokenHashes,
        };
      },
    );

    this.sessionService.announceRevoked(tokenHashes);
    notifyDetached("password changed mail failed", () =>
      this.mailer.send(getPasswordChangedMail(email, "others")),
    );
  }

  // Sets the caller's full name (already trimmed and checked by the shared
  // schema) and answers the account. Every live read (comment authors,
  // notification actors, document owners, members in Share) shows it at
  // once; presence takes it from the next collaboration ticket, so no
  // connection is closed for it (ADR-0024, decision 14). Rejects with
  // RateLimitedError (the profile bucket).
  public async updateFullName(
    { userId }: Caller,
    { fullName }: AccountProfileUpdateRequestDto,
  ): Promise<UserObject> {
    this.takeProfileToken(userId);

    const updated = await this.userRepository.updateFullName({
      fullName,
      id: userId,
    });

    // The session was valid a moment ago; an account deleted since has no
    // name to change (the server's 500, a window of milliseconds).
    if (updated === null) {
      throw new Error("The account no longer exists.");
    }

    return updated.toObject();
  }

  // Sets the caller's email once the password is checked; in one transaction
  // the address changes and every reset token of the user is deleted (a link
  // that went to the old address works no more, decision 4). After the
  // commit an "email changed" mail goes to the previous address, the new one
  // masked, never awaited; nothing goes to the new address (decision 3). No
  // session ends (decision 8). Rejects with RateLimitedError (5 in 15
  // minutes per user, shared with the password change), SameEmailError for
  // the account's own address after normalization, WrongPasswordError, and
  // UserEmailTakenError when the unique index refuses the address; nothing
  // is written or mailed then.
  public async changeEmail(
    { userId }: Caller,
    { email, password }: AccountEmailChangeRequestDto,
  ): Promise<UserObject> {
    if (!this.passwordLimiter.take(userId)) {
      throw new RateLimitedError(this.passwordLimiter.retryAfterSeconds);
    }

    const user = await this.userRepository.find(userId);

    if (user === null) {
      throw new WrongPasswordError();
    }

    const newEmail = normalizeEmail(email);

    if (user.toObject().email === newEmail) {
      throw new SameEmailError();
    }

    const isPasswordValid = await this.encrypt.verify({
      hash: user.getPasswordHash(),
      password,
    });

    if (!isPasswordValid) {
      throw new WrongPasswordError();
    }

    const { previousEmail, updated } = await this.database.transaction(
      async (executor) => {
        const result = await this.userRepository.updateEmail(
          { email: newEmail, id: userId },
          executor,
        );

        if (result === null) {
          throw new WrongPasswordError();
        }

        // Another request of the same user set this address meanwhile.
        if (result.previousEmail === newEmail) {
          throw new SameEmailError();
        }

        await this.passwordResetService.revokeAllOfUser(userId, executor);

        return { previousEmail: result.previousEmail, updated: result.user };
      },
    );

    notifyDetached("email changed mail failed", () =>
      this.mailer.send(getEmailChangedMail({ newEmail, to: previousEmail })),
    );

    return updated.toObject();
  }

  // The caller's unexpired sessions, the current one first (ADR-0024,
  // decision 6). No token hash leaves this method.
  public async listSessions({
    sessionId,
    userId,
  }: Caller): Promise<AccountSessionDto[]> {
    const sessions = await this.sessionService.listOfUser({
      currentSessionId: sessionId,
      userId,
    });

    return sessions.map((session) => ({
      id: session.id,
      userAgent: session.userAgent,
      createdAt: session.createdAt.toISOString(),
      lastUsedAt: session.lastUsedAt.toISOString(),
      isCurrent: session.isCurrent,
    }));
  }

  // Ends every other session of the caller and answers how many had not yet
  // expired. Rejects with RateLimitedError (the profile bucket).
  public async revokeOtherSessions({
    sessionId,
    userId,
  }: Caller): Promise<number> {
    this.takeProfileToken(userId);

    const { revoked, tokenHashes } =
      await this.sessionService.revokeOthersOfUser({
        currentSessionId: sessionId,
        userId,
      });

    this.sessionService.announceRevoked(tokenHashes);

    return revoked;
  }

  // Ends one other session of the caller. Rejects with RateLimitedError (the
  // profile bucket), then CurrentSessionError or SessionNotFoundError.
  public async revokeSession(
    { sessionId, userId }: Caller,
    targetId: string,
  ): Promise<void> {
    this.takeProfileToken(userId);

    await this.sessionService.revokeOfUser({
      currentSessionId: sessionId,
      sessionId: targetId,
      userId,
    });
  }

  private takeProfileToken(userId: string): void {
    if (!this.profileLimiter.take(userId)) {
      throw new RateLimitedError(this.profileLimiter.retryAfterSeconds);
    }
  }
}

export { AccountService };
