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

  // Sets a new full name (ADR-0024, decision 5) and returns the user, or
  // null when there is no such user. The name is stored as the caller
  // passes it, already checked by the shared schema.
  public async updateFullName({
    fullName,
    id,
  }: {
    fullName: string;
    id: string;
  }): Promise<null | UserEntity> {
    const [row] = await this.client
      .update(userModel)
      .set({ fullName })
      .where(eq(userModel.id, id))
      .returning();

    return row ? UserEntity.initialize(row) : null;
  }

  // Sets a new email (ADR-0024, decision 5), normalized, and returns the
  // user with the address it had before, or null when there is no such
  // user. Throws UserEmailTakenError when users_email_unique refuses it: the
  // index, not a read before the write, decides, so two accounts changing to
  // one address at once get one 200 and one 409. Run it inside a
  // transaction: the row is locked first, so the previous address is the
  // one this update replaced.
  public async updateEmail(
    { email, id }: { email: string; id: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<null | { previousEmail: string; user: UserEntity }> {
    const [current] = await executor
      .select({ email: userModel.email })
      .from(userModel)
      .where(eq(userModel.id, id))
      .for("update");

    if (current === undefined) {
      return null;
    }

    const [row] = await executor
      .update(userModel)
      .set({ email: normalizeEmail(email) })
      .where(eq(userModel.id, id))
      .returning()
      .catch((error: unknown) => {
        if (isEmailUniqueViolation(error)) {
          throw new UserEmailTakenError({ cause: error });
        }

        throw error;
      });

    return row
      ? { previousEmail: current.email, user: UserEntity.initialize(row) }
      : null;
  }

  // Deletes the user (account deletion, ADR-0024, decision 11) and answers
  // the address the row held, or null when there was no such user. The
  // database takes the rest: its sessions, documents, spaces, memberships,
  // mentions, notifications and preferences by cascade, and SET NULL leaves
  // its comments in others' documents with no author.
  public async delete(
    id: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<null | string> {
    const [row] = await executor
      .delete(userModel)
      .where(eq(userModel.id, id))
      .returning({ email: userModel.email });

    return row?.email ?? null;
  }
}

export { UserRepository };
