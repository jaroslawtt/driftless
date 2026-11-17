import { eq } from "drizzle-orm";
import { UserEmailTakenError } from "./libs/exceptions/exceptions";
import { normalizeEmail } from "./libs/helpers/helpers";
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
        email: normalizeEmail(email),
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

  // Every read and write of users.email goes through normalizeEmail, so
  // callers pass the address exactly as the user typed it.
  public async findByEmail(email: string): Promise<null | UserEntity> {
    const [row] = await this.client
      .select()
      .from(userModel)
      .where(eq(userModel.email, normalizeEmail(email)))
      .limit(1);

    return row ? UserEntity.initialize(row) : null;
  }

  // Sets a new password hash (a password reset, ADR-0024, decision 4) and
  // returns the user, or null when there is no such user. `executor` puts
  // the update into the caller's transaction.
  public async updatePasswordHash(
    { id, passwordHash }: { id: string; passwordHash: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<null | UserEntity> {
    const [row] = await executor
      .update(userModel)
      .set({ passwordHash })
      .where(eq(userModel.id, id))
      .returning();

    return row ? UserEntity.initialize(row) : null;
  }
}

export { UserRepository };
