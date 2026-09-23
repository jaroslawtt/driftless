import {
  type AuthSessionResponseDto,
  type UserSignUpRequestDto,
  UserValidationMessage,
} from "@shared/index";
import { HttpCode } from "~/libs/enums/enums";
import { HttpError } from "~/libs/exceptions/exceptions";
import { type Database } from "~/libs/packages/database/database";
import { type Encrypt } from "~/libs/packages/encrypt/encrypt";
import { type SessionService } from "~/packages/sessions/sessions";
import {
  UserEmailTakenError,
  UserEntity,
  type UserRepository,
} from "~/packages/users/users";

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
  // milliseconds and would otherwise hold a connection for them.
  public async signUp({
    email,
    fullName,
    password,
  }: UserSignUpRequestDto): Promise<AuthSessionResponseDto> {
    const passwordHash = await this.encrypt.hash(password);

    try {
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
    } catch (error) {
      if (error instanceof UserEmailTakenError) {
        throw new HttpError({
          cause: error,
          message: UserValidationMessage.EMAIL_TAKEN,
          status: HttpCode.CONFLICT,
        });
      }

      throw error;
    }
  }
}

export { AuthService };
