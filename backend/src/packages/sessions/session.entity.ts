import { type SessionNewObject, type SessionObject } from "./libs/types/types";
import { type IEntity } from "~/libs/interfaces/interfaces";

type Constructor = SessionNewObject & {
  id: null | string;
};

class SessionEntity implements IEntity<SessionObject, SessionNewObject> {
  private readonly expiresAt: Date;

  // null until the repository has saved the session.
  private readonly id: null | string;

  private readonly tokenHash: string;

  private readonly userAgent: null | string;

  private readonly userId: string;

  private constructor({
    expiresAt,
    id,
    tokenHash,
    userAgent,
    userId,
  }: Constructor) {
    this.expiresAt = expiresAt;
    this.id = id;
    this.tokenHash = tokenHash;
    this.userAgent = userAgent;
    this.userId = userId;
  }

  // A saved session, as the repository reads it back. Extra row fields
  // (created_at, last_used_at) are accepted and ignored.
  public static initialize({
    expiresAt,
    id,
    tokenHash,
    userAgent,
    userId,
  }: SessionNewObject & { id: string }): SessionEntity {
    return new SessionEntity({ expiresAt, id, tokenHash, userAgent, userId });
  }

  // `userAgent` may be left out: a session with none (a script, a test).
  public static initializeNew({
    expiresAt,
    tokenHash,
    userAgent = null,
    userId,
  }: Omit<SessionNewObject, "userAgent"> &
    Partial<Pick<SessionNewObject, "userAgent">>): SessionEntity {
    return new SessionEntity({
      expiresAt,
      id: null,
      tokenHash,
      userAgent,
      userId,
    });
  }

  // Carries the token hash for the repository to write.
  public toNewObject(): SessionNewObject {
    return {
      expiresAt: this.expiresAt,
      tokenHash: this.tokenHash,
      userAgent: this.userAgent,
      userId: this.userId,
    };
  }

  public toObject(): SessionObject {
    if (this.id === null) {
      throw new Error(
        "SessionEntity.toObject() needs a saved session: call it on the entity the repository returned.",
      );
    }

    return { expiresAt: this.expiresAt, id: this.id, userId: this.userId };
  }
}

export { SessionEntity };
