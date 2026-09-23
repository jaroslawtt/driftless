import { eq } from "drizzle-orm";
import { UserEmailTakenError } from "./libs/exceptions/exceptions";
import { UserEntity } from "./user.entity";
import { EMAIL_UNIQUE_INDEX, userModel } from "./user.model";
import { type IRepository } from "~/libs/interfaces/interfaces";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

const UNIQUE_VIOLATION = "23505";

// Drizzle wraps driver errors in DrizzleQueryError; the postgres.js error with
// the SQLSTATE and constraint name sits in `cause`.
const isEmailUniqueViolation = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }

  const { cause } = error;

  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === UNIQUE_VIOLATION &&
    "constraint_name" in cause &&
    cause.constraint_name === EMAIL_UNIQUE_INDEX
  );
};

class UserRepository implements Pick<
  IRepository<UserEntity>,
  "create" | "find"
> {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // The one place an email is normalized (ADR-0005: stored lowercased, unique
  // by index). Every read and write of users.email goes through it, so callers
  // pass the address exactly as the user typed it.
  private static normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  // Throws UserEmailTakenError when the email is taken; any other database
  // error is rethrown as is. `executor` lets the insert join a caller's
  // transaction (sign-up creates the user and the session together).
  public async create(
    user: UserEntity,
    executor: DatabaseExecutor = this.client,
  ): Promise<UserEntity> {
    const { email, fullName, passwordHash } = user.toNewObject();

    const [row] = await executor
      .insert(userModel)
      .values({
        email: UserRepository.normalizeEmail(email),
        fullName,
        passwordHash,
      })
      .returning()
      .catch((error: unknown) => {
        if (isEmailUniqueViolation(error)) {
          throw new UserEmailTakenError({ cause: error });
        }

        throw error;
      });

    if (!row) {
      throw new Error("Inserting a user returned no row.");
    }

    return UserEntity.initialize(row);
  }

  public async find(id: string): Promise<null | UserEntity> {
    const [row] = await this.client
      .select()
      .from(userModel)
      .where(eq(userModel.id, id))
      .limit(1);

    return row ? UserEntity.initialize(row) : null;
  }

  public async findByEmail(email: string): Promise<null | UserEntity> {
    const [row] = await this.client
      .select()
      .from(userModel)
      .where(eq(userModel.email, UserRepository.normalizeEmail(email)))
      .limit(1);

    return row ? UserEntity.initialize(row) : null;
  }
}

export { UserRepository };
