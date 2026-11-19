import {
  type PasswordResetConfirmRequestDto,
  type PasswordResetRequestDto,
} from "@shared/index";
import {
  PASSWORD_RESET_TOKEN_LIFETIME_MS,
  PasswordResetLimit,
  type PasswordResetLimits,
  RESET_PASSWORD_PATH,
} from "./libs/constants/constants";
import { InvalidResetTokenError } from "./libs/exceptions/exceptions";
import {
  getPasswordChangedMail,
  getPasswordResetMail,
  getPasswordSetupMail,
} from "./libs/helpers/helpers";
import { type PasswordResetRepository } from "./password-reset.repository";
import { notifyDetached } from "~/libs/helpers/helpers";
import {
  type Database,
  type DatabaseExecutor,
} from "~/libs/packages/database/database";
import { type Encrypt } from "~/libs/packages/encrypt/encrypt";
import { type IMailer } from "~/libs/packages/mailer/mailer";
import {
  ProcessRateLimiter,
  RateLimitedError,
  RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import { type Token } from "~/libs/packages/token/token";
import { type SessionService } from "~/packages/sessions/sessions";
import { normalizeEmail, type UserRepository } from "~/packages/users/users";

type Constructor = {
  database: Pick<Database, "transaction">;
  encrypt: Pick<Encrypt, "hash">;
  // FRONTEND_ORIGIN: the reset link is built on it.
  frontendOrigin: string;
  limits?: PasswordResetLimits;
  mailer: IMailer;
  now?: () => number;
  passwordResetRepository: PasswordResetRepository;
  sessionService: Pick<SessionService, "announceRevoked" | "revokeAllOfUser">;
  token: Pick<Token, "generate" | "hash">;
  userRepository: Pick<UserRepository, "findByEmail" | "updatePasswordHash">;
};

// The client address is the key of a bucket and nothing more: it is never
// stored or logged (ADR-0024, decisions 6 and 7).
type ClientAddress = { clientAddress: string };

// Password reset by email (ADR-0024, decisions 1, 4, 5, 7 and 8). The mail
// goes after the commit, never awaited, so neither the answer nor its time
// depends on whether the account exists or SMTP works.
class PasswordResetService {
  private readonly confirmByAddress: RateLimiter;

  private readonly confirmProcess: ProcessRateLimiter;

  private readonly database: Constructor["database"];

  private readonly encrypt: Constructor["encrypt"];

  private readonly frontendOrigin: string;

  private readonly mailer: IMailer;

  private readonly now: () => number;

  private readonly passwordResetRepository: PasswordResetRepository;

  private readonly requestByAddress: RateLimiter;

  private readonly requestByEmail: RateLimiter;

  private readonly requestProcess: ProcessRateLimiter;

  private readonly requestProcessRetryAfterSeconds: number;

  private readonly sessionService: Constructor["sessionService"];

  private readonly token: Constructor["token"];

  private readonly userRepository: Constructor["userRepository"];

  public constructor({
    database,
    encrypt,
    frontendOrigin,
    limits = PasswordResetLimit,
    mailer,
    now = Date.now,
    passwordResetRepository,
    sessionService,
    token,
    userRepository,
  }: Constructor) {
    this.database = database;
    this.encrypt = encrypt;
    this.frontendOrigin = frontendOrigin;
    this.mailer = mailer;
    this.now = now;
    this.passwordResetRepository = passwordResetRepository;
    this.sessionService = sessionService;
    this.token = token;
    this.userRepository = userRepository;
    this.requestByAddress = new RateLimiter({
      ...limits.REQUEST_PER_CLIENT_ADDRESS,
      now,
    });
    this.requestByEmail = new RateLimiter({
      ...limits.REQUEST_PER_EMAIL,
      now,
    });
    this.requestProcess = new ProcessRateLimiter({
      ...limits.REQUEST_PER_PROCESS,
      label:
        "password reset requests: the process limit is reached; no reset mail goes out until it refills",
      now,
    });
    this.requestProcessRetryAfterSeconds = Math.ceil(
      limits.REQUEST_PER_PROCESS.windowMs /
        limits.REQUEST_PER_PROCESS.limit /
        1000,
    );
    this.confirmByAddress = new RateLimiter({
      ...limits.CONFIRM_PER_CLIENT_ADDRESS,
      now,
    });
    this.confirmProcess = new ProcessRateLimiter({
      ...limits.CONFIRM_PER_PROCESS,
      label: "password reset confirmations: the process limit is reached",
      now,
    });
  }

  // Sets the new password from a valid link, then, in one transaction,
  // deletes the token and every other token of the user and every session;
  // after the commit the sessions' connections are closed (4401) and a
  // "password changed" mail goes to the account. Nobody is signed in.
  // Rejects with InvalidResetTokenError for an unknown, expired or used
  // token, with RateLimitedError when the client address is out of tokens.
  public async confirm({
    clientAddress,
    password,
    token,
  }: ClientAddress & PasswordResetConfirmRequestDto): Promise<void> {
    if (!this.confirmByAddress.take(clientAddress)) {
      throw new RateLimitedError(this.confirmByAddress.retryAfterSeconds);
    }

    // A signal only: an empty process bucket would let one script that
    // rotates its address lock every reset out (ADR-0024, decision 7).
    this.confirmProcess.take();

    const tokenHash = this.token.hash(token);
    const now = new Date(this.now());

    // Checked before argon2id hashes the password: a wrong token costs one
    // read, not tens of milliseconds of CPU.
    if (!(await this.passwordResetRepository.isValid({ now, tokenHash }))) {
      throw new InvalidResetTokenError();
    }

    const passwordHash = await this.encrypt.hash(password);
    const { email, tokenHashes } = await this.database.transaction(
      async (executor) => {
        const userId = await this.passwordResetRepository.consume(
          { now, tokenHash },
          executor,
        );

        if (userId === null) {
          throw new InvalidResetTokenError();
        }

        const user = await this.userRepository.updatePasswordHash(
          { id: userId, passwordHash },
          executor,
        );

        if (user === null) {
          throw new InvalidResetTokenError();
        }

        await this.passwordResetRepository.deleteAllOfUser(userId, executor);

        return {
          email: user.toObject().email,
          tokenHashes: await this.sessionService.revokeAllOfUser(
            userId,
            executor,
          ),
        };
      },
    );

    this.sessionService.announceRevoked(tokenHashes);
    notifyDetached("password changed mail failed", () =>
      this.mailer.send(getPasswordChangedMail(email)),
    );
  }

  // Deletes every reset token of the user inside the caller's transaction: a
  // password changed in the settings makes a link sent before it useless
  // (ADR-0024, decision 4).
  public async revokeAllOfUser(
    userId: string,
    executor: DatabaseExecutor,
  ): Promise<void> {
    await this.passwordResetRepository.deleteAllOfUser(userId, executor);
  }

  // Answers the same, by resolving, for every address the schema accepts:
  // the caller answers 202 whatever happened. For an unknown address the
  // same work is done (the lookup, a token and its hash) but nothing is
  // written or sent; so it is when the email's or the process's bucket is
  // empty, and then the earlier link keeps working. Only an empty bucket of
  // the client address rejects, with RateLimitedError.
  public async request({
    clientAddress,
    email,
  }: ClientAddress & PasswordResetRequestDto): Promise<void> {
    if (!this.requestByAddress.take(clientAddress)) {
      throw new RateLimitedError(this.requestByAddress.retryAfterSeconds);
    }

    const isEmailAllowed = this.requestByEmail.take(normalizeEmail(email));
    const user = await this.userRepository.findByEmail(email);
    const token = this.token.generate();
    const tokenHash = this.token.hash(token);

    // The process bucket guards SMTP, so only a mail that would go out
    // spends it.
    if (user === null || !isEmailAllowed || !this.requestProcess.take()) {
      return;
    }

    const { email: to, id: userId } = user.toObject();

    await this.storeToken({ tokenHash, userId });

    const link = `${this.frontendOrigin}${RESET_PASSWORD_PATH}#token=${token}`;

    // An account with no password gets the wording that fits (ADR-0026,
    // decision 4); the answer and the buckets are the same.
    notifyDetached("password reset mail failed", () =>
      this.mailer.send(
        user.hasPassword()
          ? getPasswordResetMail({ link, to })
          : getPasswordSetupMail({ link, to }),
      ),
    );
  }

  // The "Set a password" mail of an account that has none, asked by its own
  // signed-in user (ADR-0026, decision 5): the same token table, lifetime and
  // link as the reset; the caller has checked that the account has no
  // password. Unlike `request` it does not hide an empty bucket behind a
  // silent success: the bucket of the address (shared with anonymous
  // requests) and then the process's reject with RateLimitedError, and the
  // earlier link stays valid.
  public async requestSetup({
    email,
    userId,
  }: {
    email: string;
    userId: string;
  }): Promise<void> {
    if (!this.requestByEmail.take(normalizeEmail(email))) {
      throw new RateLimitedError(this.requestByEmail.retryAfterSeconds);
    }

    if (!this.requestProcess.take()) {
      throw new RateLimitedError(this.requestProcessRetryAfterSeconds);
    }

    const token = this.token.generate();

    await this.storeToken({ tokenHash: this.token.hash(token), userId });

    const link = `${this.frontendOrigin}${RESET_PASSWORD_PATH}#token=${token}`;

    notifyDetached("password setup mail failed", () =>
      this.mailer.send(getPasswordSetupMail({ link, to: email })),
    );
  }

  private async storeToken({
    tokenHash,
    userId,
  }: {
    tokenHash: string;
    userId: string;
  }): Promise<void> {
    await this.database.transaction(async (executor) => {
      await this.passwordResetRepository.replaceForUser(
        {
          expiresAt: new Date(this.now() + PASSWORD_RESET_TOKEN_LIFETIME_MS),
          tokenHash,
          userId,
        },
        executor,
      );
    });
  }
}

export { PasswordResetService };
