import {
  type AuthSessionResponseDto,
  type UserSignUpRequestDto,
} from "@shared/index";
import { type Database } from "~/libs/packages/database/database";
import { type Encrypt } from "~/libs/packages/encrypt/encrypt";
import { type SessionService } from "~/packages/sessions/sessions";
import { UserEntity, type UserRepository } from "~/packages/users/users";

type Constructor = {
  database: Pick<Database, "transaction">;
  encrypt: Pick<Encrypt, "hash">;
  sessionService: Pick<SessionService, "create">;
  userRepository: Pick<UserRepository, "create">;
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

      return {
        user: user.toObject(),
        session: {
          token: created.token,
          expiresAt: created.session.toObject().expiresAt.toISOString(),
        },
      };
    });
  }
}

export { AuthService };
