import { eq } from "drizzle-orm";
import { type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { UserEntity } from "./user.entity";
import { userModel } from "./user.model";
import { type IRepository } from "~/libs/interfaces/interfaces";

class UserRepository implements Pick<IRepository<UserEntity>, "create"> {
  private readonly client: PostgresJsDatabase;

  public constructor(client: PostgresJsDatabase) {
    this.client = client;
  }

  // The one place an email is normalized (ADR-0005: stored lowercased, unique
  // by index). Every read and write of users.email goes through it, so callers
  // pass the address exactly as the user typed it.
  private static normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  // Rejects with the driver's unique violation (SQLSTATE 23505, constraint
  // users_email_unique) when the email is taken.
  public async create(user: UserEntity): Promise<UserEntity> {
    const { email, fullName, passwordHash } = user.toNewObject();

    const [row] = await this.client
      .insert(userModel)
      .values({
        email: UserRepository.normalizeEmail(email),
        fullName,
        passwordHash,
      })
      .returning();

    if (!row) {
      throw new Error("Inserting a user returned no row.");
    }

    return UserEntity.initialize(row);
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
