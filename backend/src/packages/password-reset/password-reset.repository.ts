import { and, eq, gt } from "drizzle-orm";
import { passwordResetTokenModel } from "./password-reset-token.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type TokenLookup = {
  now: Date;
  tokenHash: string;
};

// The password_reset_tokens rows (ADR-0024, decision 4). A token is looked
// up by its SHA-256 only; the answers carry the user's id, never a hash.
class PasswordResetRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // Takes the token: deletes its row and returns the user's id when it has
  // not expired, else null and nothing deleted. A token taken twice, even at
  // once, is taken once: the second delete finds no row.
  public async consume(
    { now, tokenHash }: TokenLookup,
    executor: DatabaseExecutor = this.client,
  ): Promise<null | string> {
    const [row] = await executor
      .delete(passwordResetTokenModel)
      .where(
        and(
          eq(passwordResetTokenModel.tokenHash, tokenHash),
          gt(passwordResetTokenModel.expiresAt, now),
        ),
      )
      .returning({ userId: passwordResetTokenModel.userId });

    return row?.userId ?? null;
  }

  public async deleteAllOfUser(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor
      .delete(passwordResetTokenModel)
      .where(eq(passwordResetTokenModel.userId, userId));
  }

  // Whether the token exists and has not expired; reads, takes nothing.
  public async isValid({ now, tokenHash }: TokenLookup): Promise<boolean> {
    const [row] = await this.client
      .select({ id: passwordResetTokenModel.id })
      .from(passwordResetTokenModel)
      .where(
        and(
          eq(passwordResetTokenModel.tokenHash, tokenHash),
          gt(passwordResetTokenModel.expiresAt, now),
        ),
      )
      .limit(1);

    return row !== undefined;
  }

  // The user's only token from now on: the earlier ones are deleted in the
  // same transaction, so an earlier link stops working (ADR-0024, decision 4).
  public async replaceForUser(
    {
      expiresAt,
      tokenHash,
      userId,
    }: { expiresAt: Date; tokenHash: string; userId: string },
    executor: DatabaseExecutor,
  ): Promise<void> {
    await this.deleteAllOfUser(userId, executor);
    await executor
      .insert(passwordResetTokenModel)
      .values({ expiresAt, tokenHash, userId });
  }
}

export { PasswordResetRepository };
