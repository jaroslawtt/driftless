import { type UserNewObject, type UserObject } from "./libs/types/types";
import { type IEntity } from "~/libs/interfaces/interfaces";

type Constructor = UserNewObject & {
  id: null | string;
};

class UserEntity implements IEntity<UserObject, UserNewObject> {
  private readonly email: string;

  private readonly fullName: string;

  // null until the repository has saved the user.
  private readonly id: null | string;

  private readonly passwordHash: null | string;

  private constructor({ email, fullName, id, passwordHash }: Constructor) {
    this.email = email;
    this.fullName = fullName;
    this.id = id;
    this.passwordHash = passwordHash;
  }

  // A saved user, as the repository reads it back. Extra row fields (the
  // timestamps) are accepted and ignored.
  public static initialize({
    email,
    fullName,
    id,
    passwordHash,
  }: UserNewObject & { id: string }): UserEntity {
    return new UserEntity({ email, fullName, id, passwordHash });
  }

  public static initializeNew({
    email,
    fullName,
    passwordHash,
  }: UserNewObject): UserEntity {
    return new UserEntity({ email, fullName, id: null, passwordHash });
  }

  // For the password checks only. Never put it in a response. null for an
  // account with no password: it must never reach `encrypt.verify` and never
  // counts as a correct password (ADR-0026, decision 2).
  public getPasswordHash(): null | string {
    return this.passwordHash;
  }

  public hasPassword(): boolean {
    return this.passwordHash !== null;
  }

  // Includes the password hash, for the repository to write it. Never put it
  // in a response.
  public toNewObject(): UserNewObject {
    return {
      email: this.email,
      fullName: this.fullName,
      passwordHash: this.passwordHash,
    };
  }

  public toObject(): UserObject {
    if (this.id === null) {
      throw new Error(
        "UserEntity.toObject() needs a saved user: call it on the entity the repository returned.",
      );
    }

    return { email: this.email, fullName: this.fullName, id: this.id };
  }
}

export { UserEntity };
