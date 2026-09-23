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

  private readonly userId: string;

  private constructor({ expiresAt, id, tokenHash, userId }: Constructor) {
    this.expiresAt = expiresAt;
    this.id = id;
    this.tokenHash = tokenHash;
    this.userId = userId;
  }

  // A saved session, as the repository reads it back. Extra row fields
  // (created_at) are accepted and ignored.
  public static initialize({
    expiresAt,
    id,
    tokenHash,
    userId,
  }: SessionNewObject & { id: string }): SessionEntity {
    return new SessionEntity({ expiresAt, id, tokenHash, userId });
  }

  public static initializeNew({
    expiresAt,
    tokenHash,
    userId,
  }: SessionNewObject): SessionEntity {
    return new SessionEntity({ expiresAt, id: null, tokenHash, userId });
  }

  // Carries the token hash for the repository to write.
  public toNewObject(): SessionNewObject {
    return {
      expiresAt: this.expiresAt,
      tokenHash: this.tokenHash,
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
