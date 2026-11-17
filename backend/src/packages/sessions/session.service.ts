import { SessionRule } from "./libs/enums/enums";
import { type ISessionRevocationListener } from "./libs/interfaces/interfaces";
import { SessionEntity } from "./session.entity";
import { type SessionRepository } from "./session.repository";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { type Token } from "~/libs/packages/token/token";

type Constructor = {
  sessionRepository: SessionRepository;
  token: Token;
};

type CreatedSession = {
  session: SessionEntity;
  // The raw token: returned to the caller once and never stored.
  token: string;
};

const NO_REVOCATION_LISTENER: ISessionRevocationListener = {
  onSessionRevoked: () => {},
};

// Sessions in the database (ADR-0005, decision 4). Callers hold the raw
// token; every lookup hashes it first, because only the hash is stored.
class SessionService {
  private revocationListener: ISessionRevocationListener =
    NO_REVOCATION_LISTENER;

  private readonly sessionRepository: SessionRepository;

  private readonly token: Token;

  public constructor({ sessionRepository, token }: Constructor) {
    this.sessionRepository = sessionRepository;
    this.token = token;
  }

  // `executor` puts the insert into a caller's transaction.
  public async create(
    userId: string,
    executor?: DatabaseExecutor,
  ): Promise<CreatedSession> {
    const token = this.token.generate();
    const session = await this.sessionRepository.create(
      SessionEntity.initializeNew({
        expiresAt: new Date(Date.now() + SessionRule.LIFETIME_IN_MILLISECONDS),
        tokenHash: this.token.hash(token),
        userId,
      }),
      executor,
    );

    return { session, token };
  }

  public async findValid(token: string): Promise<null | SessionEntity> {
    return await this.sessionRepository.findValidByTokenHash({
      now: new Date(),
      tokenHash: this.token.hash(token),
    });
  }

  // Returns false when no session had this token; revoking twice is harmless.
  // A revoked session's open websocket connections are closed through the
  // listener (ADR-0010, decision 10).
  public async revoke(token: string): Promise<boolean> {
    const tokenHash = this.token.hash(token);
    const isRevoked = await this.sessionRepository.deleteByTokenHash(tokenHash);

    if (isRevoked) {
      this.revocationListener.onSessionRevoked(tokenHash);
    }

    return isRevoked;
  }

  // Deletes every session of the user inside the caller's transaction and
  // returns their token hashes. Nobody is told yet: a database cascade or a
  // rolled-back transaction would tell nothing either, so the caller hands
  // the hashes to announceRevoked after its commit (ADR-0024, decision 8).
  public async revokeAllOfUser(
    userId: string,
    executor?: DatabaseExecutor,
  ): Promise<string[]> {
    return await this.sessionRepository.deleteAllOfUser(userId, executor);
  }

  // Tells the listener of each revoked session, so their open connections
  // close with 4401 (ADR-0010, decision 10).
  public announceRevoked(tokenHashes: readonly string[]): void {
    for (const tokenHash of tokenHashes) {
      // One failing call must not keep the others' connections open.
      try {
        this.revocationListener.onSessionRevoked(tokenHash);
      } catch (error: unknown) {
        console.error(
          "session revocation listener failed",
          toSafeLogEntry(error),
        );
      }
    }
  }

  // Called once, by the collaboration barrel with its room registry: a
  // setter, so sessions never import collaboration.
  public setRevocationListener(listener: ISessionRevocationListener): void {
    this.revocationListener = listener;
  }
}

export { SessionService };
export { type CreatedSession };
