import {
  type AuthSessionResponseDto,
  type UserSignInRequestDto,
  type UserSignUpRequestDto,
} from "@shared/index";
import { DUMMY_PASSWORD_HASH } from "./libs/constants/constants";
import { InvalidCredentialsError } from "./libs/exceptions/exceptions";
import { type Database } from "~/libs/packages/database/database";
import { type Encrypt } from "~/libs/packages/encrypt/encrypt";
import {
  type CreatedSession,
  type SessionService,
} from "~/packages/sessions/sessions";
import {
  UserEntity,
  type UserObject,
  type UserRepository,
} from "~/packages/users/users";

type Constructor = {
  database: Pick<Database, "transaction">;
  encrypt: Pick<Encrypt, "hash" | "verify">;
  sessionService: Pick<SessionService, "create" | "findValid" | "revoke">;
  userRepository: Pick<UserRepository, "create" | "find" | "findByEmail">;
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

class AuthService {
  private readonly database: Constructor["database"];

  private readonly encrypt: Constructor["encrypt"];

  private readonly sessionService: Constructor["sessionService"];

  private readonly userRepository: Constructor["userRepository"];

  public constructor({
    database,
    encrypt,
    sessionService,
    userRepository,
  }: Constructor) {
    this.database = database;
    this.encrypt = encrypt;
    this.sessionService = sessionService;
    this.userRepository = userRepository;
  }

  // The user of a valid session with this token; null for a token that was
  // never issued, was revoked or has expired (expires_at <= now).
  public async authenticate(token: string): Promise<null | UserObject> {
    const session = await this.sessionService.findValid(token);

    if (session === null) {
      return null;
    }

    const user = await this.userRepository.find(session.toObject().userId);

    return user?.toObject() ?? null;
  }

  // The expiry of a valid session with this token, ISO 8601; null for one
  // that is unknown, revoked or expired. For GET /auth/me (ADR-0023,
  // decision 5): a session opened before the offline epic has no expiry
  // marker in the browser, and this is where the marker comes from.
  public async getSessionExpiry(token: string): Promise<null | string> {
    const session = await this.sessionService.findValid(token);

    return session?.toObject().expiresAt.toISOString() ?? null;
  }

  // An unknown email and a wrong password reject alike, with
  // InvalidCredentialsError, and cost alike: with no user the password is
  // still verified, against DUMMY_PASSWORD_HASH, so the response time does not
  // tell which emails have an account. The controller answers with one 401.
  public async signIn({
    email,
    password,
  }: UserSignInRequestDto): Promise<AuthSessionResponseDto> {
    const user = await this.userRepository.findByEmail(email);
    const isPasswordValid = await this.encrypt.verify({
      hash: user?.getPasswordHash() ?? DUMMY_PASSWORD_HASH,
      password,
    });

    if (user === null || !isPasswordValid) {
      throw new InvalidCredentialsError();
    }

    const created = await this.sessionService.create(user.toObject().id);

    return toAuthSessionResponse(user, created);
  }

  // Revokes the session of this token; a second call finds nothing to delete.
  public async signOut(token: string): Promise<void> {
    await this.sessionService.revoke(token);
  }

  // Creates the user and their first session in one transaction: if the
  // session insert fails, the user row is rolled back, so a failed sign-up
  // does not leave a user behind whose email would answer 409 to a retry. The
  // password is hashed before the transaction opens — argon2id takes tens of
  // milliseconds and would otherwise hold a connection for them. A taken
  // email rejects with UserEmailTakenError; the controller answers it with 409.
  public async signUp({
    email,
    fullName,
    password,
  }: UserSignUpRequestDto): Promise<AuthSessionResponseDto> {
    const passwordHash = await this.encrypt.hash(password);

    return await this.database.transaction(async (executor) => {
      const user = await this.userRepository.create(
        UserEntity.initializeNew({ email, fullName, passwordHash }),
        executor,
      );
      const created = await this.sessionService.create(
        user.toObject().id,
        executor,
      );

      return toAuthSessionResponse(user, created);
    });
  }
}

export { AuthService };
