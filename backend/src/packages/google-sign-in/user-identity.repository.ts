import { and, eq } from "drizzle-orm";
import { IdentityTakenError } from "./libs/exceptions/exceptions";
import {
  IDENTITY_SUBJECT_UNIQUE,
  IDENTITY_USER_UNIQUE,
  userIdentityModel,
} from "./user-identity.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

const UNIQUE_VIOLATION = "23505";

type UserIdentityRow = typeof userIdentityModel.$inferSelect;

type NewUserIdentity = {
  email: string;
  provider: "google";
  subject: string;
  userId: string;
};

// Drizzle wraps driver errors in DrizzleQueryError; the postgres.js error with
// the SQLSTATE and constraint name sits in `cause`.
const isIdentityUniqueViolation = (error: unknown): boolean => {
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
    (cause.constraint_name === IDENTITY_SUBJECT_UNIQUE ||
      cause.constraint_name === IDENTITY_USER_UNIQUE)
  );
};

class UserIdentityRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // Throws IdentityTakenError when the subject or the user already has an
  // identity of this provider (the unique indexes decide, so two requests
  // racing for one subject get one row).
  public async create(
    identity: NewUserIdentity,
    executor: DatabaseExecutor = this.client,
  ): Promise<UserIdentityRow> {
    const [row] = await executor
      .insert(userIdentityModel)
      .values(identity)
      .returning()
      .catch((error: unknown) => {
        if (isIdentityUniqueViolation(error)) {
          throw new IdentityTakenError({ cause: error });
        }

        throw error;
      });

    if (!row) {
      throw new Error("Inserting an identity returned no row.");
    }

    return row;
  }

  // Deletes the user's identity of the provider inside the caller's
  // transaction and answers it, or null when there was none (a parallel
  // disconnect won).
  public async deleteByUserId(
    provider: "google",
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<null | UserIdentityRow> {
    const [row] = await executor
      .delete(userIdentityModel)
      .where(
        and(
          eq(userIdentityModel.provider, provider),
          eq(userIdentityModel.userId, userId),
        ),
      )
      .returning();

    return row ?? null;
  }

  // By the provider's subject only, never by address (ADR-0026, decision 2).
  public async findBySubject(
    provider: "google",
    subject: string,
  ): Promise<null | UserIdentityRow> {
    const [row] = await this.client
      .select()
      .from(userIdentityModel)
      .where(
        and(
          eq(userIdentityModel.provider, provider),
          eq(userIdentityModel.subject, subject),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  public async findByUserId(
    provider: "google",
    userId: string,
  ): Promise<null | UserIdentityRow> {
    const [row] = await this.client
      .select()
      .from(userIdentityModel)
      .where(
        and(
          eq(userIdentityModel.provider, provider),
          eq(userIdentityModel.userId, userId),
        ),
      )
      .limit(1);

    return row ?? null;
  }
}

export { UserIdentityRepository };
export type { NewUserIdentity, UserIdentityRow };
