import {
  type AuthSessionResponseDto,
  type GoogleAuthorizationResponseDto,
  type GoogleSignInRequestDto,
} from "@shared/index";
import { GoogleSignInLimit } from "./libs/constants/constants";
import {
  AlreadyLinkedError,
  IdentityTakenError,
  LinkRequiredError,
} from "./libs/exceptions/exceptions";
import { getNewAccountName } from "./libs/helpers/helpers";
import { type PendingLinkStore } from "./libs/packages/pending-link-store/pending-link-store";
import { type UserIdentityRepository } from "./user-identity.repository";
import { type Database } from "~/libs/packages/database/database";
import {
  type OidcClient,
  OidcRejectedError,
  OidcUnavailableError,
} from "~/libs/packages/oidc-client/oidc-client";
import {
  RateLimitedError,
  RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import { type SignInLimiters } from "~/packages/auth/auth";
import { UNKNOWN_CLIENT_ADDRESS } from "~/packages/auth/libs/helpers/helpers";
import {
  type CreatedSession,
  type SessionService,
} from "~/packages/sessions/sessions";
import {
  normalizeEmail,
  UserEmailTakenError,
  UserEntity,
  type UserRepository,
} from "~/packages/users/users";

const PROVIDER = "google";

type Constructor = {
  authorizationLimit?: { limit: number; windowMs: number };
  database: Pick<Database, "transaction">;
  identityRepository: Pick<
    UserIdentityRepository,
    "create" | "findBySubject" | "findByUserId"
  >;
  now?: () => number;
  oidcClient: Pick<OidcClient, "buildAuthorizationUrl" | "exchangeCode">;
  pendingLinkStore: Pick<PendingLinkStore, "issue">;
  sessionService: Pick<SessionService, "create">;
  signInLimiters: SignInLimiters;
  userRepository: Pick<UserRepository, "create" | "find" | "findByEmail">;
};

// What the Next server forwarded of the browser's request (ADR-0024,
// decision 6).
type ForwardedClient = {
  clientAddress?: string;
  userAgent?: string | undefined;
};

type SignInResult = {
  // true: a new account was made (201); false: a known subject signed in (200).
  isCreated: boolean;
  response: AuthSessionResponseDto;
};

const toAuthSessionResponse = (
  user: UserEntity,
  created: CreatedSession,
): AuthSessionResponseDto => {
  return {
    user: user.toObject(),
    session: {
      token: created.token,
      expiresAt: created.session.toObject().expiresAt.toISOString(),
    },
  };
};

// Only kinds of events and our own codes reach the log (ADR-0026, decision
// 13): never the code, a token, `sub`, an address or a name.
const logEvent = (event: string, details: { reason?: string } = {}): void => {
  console.warn("google-sign-in", { event, ...details });
};

// Sign-in and sign-up with Google (ADR-0026). The backend asks the provider
// for the code exchange and the ID token's checks (the oidc-client package);
// the browser never talks to it.
class GoogleSignInService {
  private readonly authorizationLimiter: RateLimiter;

  private readonly database: Constructor["database"];

  private readonly identityRepository: Constructor["identityRepository"];

  private readonly oidcClient: Constructor["oidcClient"];

  private readonly pendingLinkStore: Constructor["pendingLinkStore"];

  private readonly sessionService: Constructor["sessionService"];

  private readonly signInLimiters: SignInLimiters;

  private readonly userRepository: Constructor["userRepository"];

  public constructor({
    authorizationLimit = GoogleSignInLimit.AUTHORIZATION_PER_CLIENT_ADDRESS,
    database,
    identityRepository,
    now = Date.now,
    oidcClient,
    pendingLinkStore,
    sessionService,
    signInLimiters,
    userRepository,
  }: Constructor) {
    this.authorizationLimiter = new RateLimiter({ ...authorizationLimit, now });
    this.database = database;
    this.identityRepository = identityRepository;
    this.oidcClient = oidcClient;
    this.pendingLinkStore = pendingLinkStore;
    this.sessionService = sessionService;
    this.signInLimiters = signInLimiters;
    this.userRepository = userRepository;
  }

  // The address the browser goes to, and the state, nonce and code verifier
  // the frontend keeps in its cookie. Rejects with RateLimitedError (60 a
  // minute per client address, spent by every request that passed the
  // schema) and OidcUnavailableError.
  public async startAuthorization({
    clientAddress = UNKNOWN_CLIENT_ADDRESS,
  }: Pick<
    ForwardedClient,
    "clientAddress"
  > = {}): Promise<GoogleAuthorizationResponseDto> {
    if (!this.authorizationLimiter.take(clientAddress)) {
      throw new RateLimitedError(this.authorizationLimiter.retryAfterSeconds);
    }

    return await this.oidcClient
      .buildAuthorizationUrl()
      .catch((error: unknown) => {
        if (error instanceof OidcUnavailableError) {
          logEvent("discovery-failed", { reason: error.reason });
        }

        throw error;
      });
  }

  // Exchanges the code and signs in (ADR-0026, decisions 5 and 8). In order:
  // the sign-in bucket of the client address (RateLimitedError), then the
  // provider: OidcUnavailableError, OidcRejectedError,
  // OidcEmailUnverifiedError; then the database: a known subject signs in; an
  // unknown subject with a free address makes an account with no password, its
  // identity and its session in one transaction; an address taken by an
  // account rejects with AlreadyLinkedError (that account has another Google
  // identity) or LinkRequiredError (nothing is written).
  public async signIn(
    { code, codeVerifier, nonce }: GoogleSignInRequestDto,
    { clientAddress = UNKNOWN_CLIENT_ADDRESS, userAgent }: ForwardedClient = {},
  ): Promise<SignInResult> {
    const { byAddress, process } = this.signInLimiters;

    if (!byAddress.take(clientAddress)) {
      throw new RateLimitedError(byAddress.retryAfterSeconds);
    }

    process.take();

    const identity = await this.oidcClient
      .exchangeCode({ code, codeVerifier, nonce })
      .catch((error: unknown) => {
        if (error instanceof OidcUnavailableError) {
          logEvent("provider-unavailable", { reason: error.reason });
        } else if (error instanceof OidcRejectedError) {
          logEvent("id-token-rejected", { reason: error.reason });
        }

        throw error;
      });
    const email = normalizeEmail(identity.email);
    const known = await this.signInKnownSubject(identity.subject, userAgent);

    if (known !== null) {
      return known;
    }

    const existing = await this.userRepository.findByEmail(email);

    if (existing !== null) {
      return await this.rejectTakenAddress({
        accountId: existing.toObject().id,
        email,
        subject: identity.subject,
      });
    }

    try {
      return await this.createAccount({
        email,
        name: identity.name,
        subject: identity.subject,
        userAgent,
      });
    } catch (error) {
      // A race: another request took the address or this subject first.
      if (error instanceof UserEmailTakenError) {
        const taken = await this.userRepository.findByEmail(email);

        if (taken !== null) {
          return await this.rejectTakenAddress({
            accountId: taken.toObject().id,
            email,
            subject: identity.subject,
          });
        }
      }

      if (error instanceof IdentityTakenError) {
        const raced = await this.signInKnownSubject(
          identity.subject,
          userAgent,
        );

        if (raced !== null) {
          return raced;
        }
      }

      throw error;
    }
  }

  private async createAccount({
    email,
    name,
    subject,
    userAgent,
  }: {
    email: string;
    name: null | string;
    subject: string;
    userAgent: string | undefined;
  }): Promise<SignInResult> {
    const response = await this.database.transaction(async (executor) => {
      const user = await this.userRepository.create(
        UserEntity.initializeNew({
          email,
          fullName: getNewAccountName({ email, name }),
          passwordHash: null,
        }),
        executor,
      );

      await this.identityRepository.create(
        {
          email,
          provider: PROVIDER,
          subject,
          userId: user.toObject().id,
        },
        executor,
      );

      const created = await this.sessionService.create(user.toObject().id, {
        executor,
        userAgent,
      });

      return toAuthSessionResponse(user, created);
    });

    return { isCreated: true, response };
  }

  private async rejectTakenAddress({
    accountId,
    email,
    subject,
  }: {
    accountId: string;
    email: string;
    subject: string;
  }): Promise<never> {
    const linked = await this.identityRepository.findByUserId(
      PROVIDER,
      accountId,
    );

    if (linked !== null) {
      throw new AlreadyLinkedError();
    }

    throw new LinkRequiredError({
      email,
      linkToken: this.pendingLinkStore.issue({
        accountId,
        email,
        kind: "sign-in",
        subject,
      }),
    });
  }

  // The identity found by the subject signs in as its account, whatever
  // address the account has now.
  private async signInKnownSubject(
    subject: string,
    userAgent: string | undefined,
  ): Promise<null | SignInResult> {
    const identity = await this.identityRepository.findBySubject(
      PROVIDER,
      subject,
    );

    if (identity === null) {
      return null;
    }

    const user = await this.userRepository.find(identity.userId);

    if (user === null) {
      return null;
    }

    const created = await this.sessionService.create(user.toObject().id, {
      userAgent,
    });

    return { isCreated: false, response: toAuthSessionResponse(user, created) };
  }
}

export { GoogleSignInService };
export type { ForwardedClient, SignInResult };
