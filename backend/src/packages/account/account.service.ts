import {
  type AccountDeleteRequestDto,
  type AccountDeletionSummaryResponseDto,
  type AccountEmailChangeRequestDto,
  type AccountPasswordChangeRequestDto,
  type AccountProfileUpdateRequestDto,
  type AccountSessionDto,
} from "@shared/index";
import { type AccountRepository } from "./account.repository";
import { AccountLimit, type AccountLimits } from "./libs/constants/constants";
import {
  AccountGoneError,
  EmailMismatchError,
  PasswordRequiredError,
  SameEmailError,
  WrongPasswordError,
} from "./libs/exceptions/exceptions";
import {
  getAccountDeletedMail,
  getEmailChangedMail,
} from "./libs/helpers/helpers";
import { notifyDetached } from "~/libs/helpers/helpers";
import { type Database } from "~/libs/packages/database/database";
import { type Encrypt } from "~/libs/packages/encrypt/encrypt";
import { type IMailer } from "~/libs/packages/mailer/mailer";
import {
  RateLimitedError,
  RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import {
  type DocumentRepository,
  type DocumentService,
} from "~/packages/documents/documents";
import {
  getPasswordChangedMail,
  type PasswordResetService,
} from "~/packages/password-reset/password-reset";
import { type SessionService } from "~/packages/sessions/sessions";
import {
  type AvatarUpload,
  type UserAvatarService,
} from "~/packages/user-avatars/user-avatars";
import {
  normalizeEmail,
  type UserEntity,
  type UserObject,
  type UserRepository,
} from "~/packages/users/users";

type Constructor = {
  accountRepository: Pick<
    AccountRepository,
    "findDeletionSummary" | "lockOwnedForDeletion"
  >;
  database: Pick<Database, "transaction">;
  documentRepository: Pick<DocumentRepository, "findAttachmentStorageKeys">;
  // Closes the deleted documents' rooms and deletes their files after the
  // commit (announceDeleted).
  documentService: Pick<DocumentService, "announceDeleted">;
  encrypt: Pick<Encrypt, "hash" | "verify">;
  limits?: AccountLimits;
  mailer: IMailer;
  now?: () => number;
  passwordResetService: Pick<PasswordResetService, "revokeAllOfUser">;
  sessionService: Pick<
    SessionService,
    | "announceRevoked"
    | "listOfUser"
    | "revokeAllOfUser"
    | "revokeOfUser"
    | "revokeOthersOfUser"
  >;
  userAvatarService: Pick<
    UserAvatarService,
    "deleteFile" | "lockStorageKey" | "readUpload" | "remove" | "save"
  >;
  userRepository: Pick<
    UserRepository,
    "delete" | "find" | "updateEmail" | "updateFullName" | "updatePasswordHash"
  >;
};

// Who is asking: the user and the session of the request (sessionPlugin).
type Caller = {
  sessionId: string;
  userId: string;
};

// The caller's own account (ADR-0024, decisions 5-8): the name, the email,
// the password and the sessions. Every method acts only on the caller's rows.
// The password hash of an account that has one. An account with none
// (Google only) rejects with PasswordRequiredError: null never reaches
// `encrypt.verify` and never counts as a correct password (ADR-0026,
// decision 2). Called right after the 429 and the read of the user, before
// any check of the body.
const requirePasswordHash = (user: UserEntity): string => {
  const hash = user.getPasswordHash();

  if (hash === null) {
    throw new PasswordRequiredError();
  }

  return hash;
};

class AccountService {
  private readonly accountRepository: Constructor["accountRepository"];

  private readonly database: Constructor["database"];

  private readonly documentRepository: Constructor["documentRepository"];

  private readonly documentService: Constructor["documentService"];

  private readonly encrypt: Constructor["encrypt"];

  private readonly mailer: IMailer;

  private readonly passwordLimiter: RateLimiter;

  private readonly passwordResetService: Constructor["passwordResetService"];

  private readonly profileLimiter: RateLimiter;

  private readonly sessionService: Constructor["sessionService"];

  private readonly userAvatarService: Constructor["userAvatarService"];

  private readonly userRepository: Constructor["userRepository"];

  public constructor({
    accountRepository,
    database,
    documentRepository,
    documentService,
    encrypt,
    limits = AccountLimit,
    mailer,
    now = Date.now,
    passwordResetService,
    sessionService,
    userAvatarService,
    userRepository,
  }: Constructor) {
    this.accountRepository = accountRepository;
    this.database = database;
    this.documentRepository = documentRepository;
    this.documentService = documentService;
    this.encrypt = encrypt;
    this.mailer = mailer;
    this.passwordResetService = passwordResetService;
    this.sessionService = sessionService;
    this.userAvatarService = userAvatarService;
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
    // account to change: 401, as a session that no longer exists.
    if (user === null) {
      throw new AccountGoneError();
    }

    const isCurrentValid = await this.encrypt.verify({
      hash: requirePasswordHash(user),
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

        // The account was deleted after the password was checked: 401.
        if (updated === null) {
          throw new AccountGoneError();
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
  // notification actors, document and space owners) shows it at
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
    // name to change: 401, as the session plugin answers for it.
    if (updated === null) {
      throw new AccountGoneError();
    }

    return updated.toObject();
  }

  // Sets the caller's avatar (ADR-0024, decision 9) and answers its version.
  // The order of refusals is decision 15's: the upload is read and checked
  // first (400, 411, 413, 422; at most 512 KiB, in memory, nothing written),
  // then the profile bucket (429), then it is stored.
  public async updateAvatar(
    { userId }: Caller,
    request: Parameters<Constructor["userAvatarService"]["readUpload"]>[0],
  ): Promise<number> {
    const upload: AvatarUpload =
      await this.userAvatarService.readUpload(request);

    this.takeProfileToken(userId);

    return await this.userAvatarService.save(userId, upload);
  }

  // Removes the caller's avatar, if any. Rejects with RateLimitedError (the
  // profile bucket).
  public async removeAvatar({ userId }: Caller): Promise<void> {
    this.takeProfileToken(userId);

    await this.userAvatarService.remove(userId);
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

    // A user deleted since the session was read: 401 (AccountGoneError).
    if (user === null) {
      throw new AccountGoneError();
    }

    // Before anything about the body: this is the account's state.
    const passwordHash = requirePasswordHash(user);
    const newEmail = normalizeEmail(email);

    if (user.toObject().email === newEmail) {
      throw new SameEmailError();
    }

    const isPasswordValid = await this.encrypt.verify({
      hash: passwordHash,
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

        // The account was deleted after the password was checked: 401.
        if (result === null) {
          throw new AccountGoneError();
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

  // What deleting the caller's account takes with it (ADR-0024, decision
  // 11): their documents in any state, those shared, the people who lose
  // access, their spaces. The browser adds its own count of unsent changes.
  public async summarizeDeletion({
    userId,
  }: Caller): Promise<AccountDeletionSummaryResponseDto> {
    return await this.accountRepository.findDeletionSummary(userId);
  }

  // Deletes the caller's account (ADR-0024, decision 11) once the typed
  // email is the account's and the password is right; documents others use
  // go with it (the owner's decision A). In one transaction: the caller's
  // spaces and documents are locked in id order, the documents' attachment
  // keys read, every session deleted (its hash kept), the avatar's key read
  // and the user row deleted, which takes the rest by cascade. After the
  // commit: the sessions' connections close (4401), the documents' rooms
  // close without a write (4404) and their files and the avatar's are
  // deleted, and an "account deleted"
  // mail goes to the address the row held, never awaited; a failure there
  // is logged and changes no answer. Rejects with RateLimitedError (5 in 15
  // minutes per user, shared with the password and email changes),
  // EmailMismatchError and WrongPasswordError, all before anything is
  // written, and AccountGoneError when another deletion committed before
  // this one read the account.
  public async deleteAccount(
    { userId }: Caller,
    { email, password }: AccountDeleteRequestDto,
  ): Promise<void> {
    if (!this.passwordLimiter.take(userId)) {
      throw new RateLimitedError(this.passwordLimiter.retryAfterSeconds);
    }

    const user = await this.userRepository.find(userId);

    // The session was valid a moment ago; an account deleted since (a
    // second deletion that committed first) has no password to check: 401,
    // as the session plugin answers for the session that is gone with it.
    if (user === null) {
      throw new AccountGoneError();
    }

    // Before the typed email: the account's state, not the body's.
    const passwordHash = requirePasswordHash(user);

    if (normalizeEmail(email) !== user.toObject().email) {
      throw new EmailMismatchError();
    }

    const isPasswordValid = await this.encrypt.verify({
      hash: passwordHash,
      password,
    });

    if (!isPasswordValid) {
      throw new WrongPasswordError();
    }

    const deleted = await this.database.transaction(async (executor) => {
      const documentIds = await this.accountRepository.lockOwnedForDeletion(
        userId,
        executor,
      );
      const storageKeys =
        await this.documentRepository.findAttachmentStorageKeys(
          documentIds,
          executor,
        );
      const tokenHashes = await this.sessionService.revokeAllOfUser(
        userId,
        executor,
      );
      // Under the user's avatar lock, so an upload still running cannot
      // leave a file the deletion did not see.
      const avatarKey = await this.userAvatarService.lockStorageKey(
        userId,
        executor,
      );
      const address = await this.userRepository.delete(userId, executor);

      return address === null
        ? null
        : { address, avatarKey, documentIds, storageKeys, tokenHashes };
    });

    // Another deletion of the same account committed first and did the rest.
    if (deleted === null) {
      return;
    }

    this.sessionService.announceRevoked(deleted.tokenHashes);
    await this.documentService.announceDeleted({
      documentIds: deleted.documentIds,
      storageKeys: deleted.storageKeys,
    });

    if (deleted.avatarKey !== null) {
      await this.userAvatarService.deleteFile(deleted.avatarKey);
    }
    notifyDetached("account deleted mail failed", () =>
      this.mailer.send(getAccountDeletedMail(deleted.address)),
    );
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
