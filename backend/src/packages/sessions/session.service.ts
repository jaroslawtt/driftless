import { AccountRule } from "@shared/index";
import { SessionRule } from "./libs/enums/enums";
import {
  CurrentSessionError,
  SessionNotFoundError,
} from "./libs/exceptions/exceptions";
import { type ISessionRevocationListener } from "./libs/interfaces/interfaces";
import { SessionEntity } from "./session.entity";
import {
  type SessionListRow,
  type SessionRepository,
} from "./session.repository";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { type Token } from "~/libs/packages/token/token";

type Constructor = {
  sessionRepository: SessionRepository;
  token: Token;
};

type CreateOptions = {
  // Puts the insert into a caller's transaction (sign-up).
  executor?: DatabaseExecutor;
  // What the Next server forwarded of the browser's User-Agent (ADR-0024,
  // decision 6); absent or empty is none.
  userAgent?: string | undefined;
};

// One of the user's sessions for their list: never the token's hash.
type UserSession = SessionListRow & { isCurrent: boolean };

type RevokedOthers = {
  // How many of them had not yet expired: the sessions the user saw.
  revoked: number;
  // For announceRevoked, after the caller's commit.
  tokenHashes: string[];
};

// A UUID in any case: an id of another shape is no session, and a query with
// it would fail in PostgreSQL.
const UUID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;

// The user agent as the session keeps it: trimmed, cut to 512 code points
// (a cut never splits a surrogate pair), null when empty.
const toStoredUserAgent = (value: string | undefined): null | string => {
  const trimmed = value?.trim() ?? "";

  return trimmed === ""
    ? null
    : Array.from(trimmed).slice(0, AccountRule.USER_AGENT_MAX_LENGTH).join("");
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

  public async create(
    userId: string,
    { executor, userAgent }: CreateOptions = {},
  ): Promise<CreatedSession> {
    const token = this.token.generate();
    const session = await this.sessionRepository.create(
      SessionEntity.initializeNew({
        expiresAt: new Date(Date.now() + SessionRule.LIFETIME_IN_MILLISECONDS),
        tokenHash: this.token.hash(token),
        userAgent: toStoredUserAgent(userAgent),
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

  // The user's unexpired sessions (ADR-0024, decision 6): the one of the
  // request first, then the most recently used.
  public async listOfUser({
    currentSessionId,
    userId,
  }: {
    currentSessionId: string;
    userId: string;
  }): Promise<UserSession[]> {
    const rows = await this.sessionRepository.findValidOfUser({
      now: new Date(),
      userId,
    });
    const sessions = rows.map((row) => ({
      ...row,
      isCurrent: row.id === currentSessionId,
    }));

    return [
      ...sessions.filter((session) => session.isCurrent),
      ...sessions.filter((session) => !session.isCurrent),
    ];
  }

  // Revokes one other session of the user and closes its connections (4401)
  // once it is deleted. Rejects with CurrentSessionError for the session of
  // the request and with SessionNotFoundError for an id that is no unexpired
  // session of this user (another user's, an unknown or an expired one).
  public async revokeOfUser({
    currentSessionId,
    sessionId,
    userId,
  }: {
    currentSessionId: string;
    sessionId: string;
    userId: string;
  }): Promise<void> {
    if (sessionId.toLowerCase() === currentSessionId.toLowerCase()) {
      throw new CurrentSessionError();
    }

    if (!UUID_PATTERN.test(sessionId)) {
      throw new SessionNotFoundError();
    }

    const revoked = await this.sessionRepository.deleteOfUser({
      exceptId: currentSessionId,
      id: sessionId.toLowerCase(),
      userId,
    });

    if (revoked === null) {
      throw new SessionNotFoundError();
    }

    this.announceRevoked([revoked.tokenHash]);

    if (revoked.expiresAt.getTime() <= Date.now()) {
      throw new SessionNotFoundError();
    }
  }

  // Deletes every session of the user but the one of the request (expired
  // ones too) inside the caller's transaction and returns their hashes.
  // Nobody is told yet: the caller hands them to announceRevoked after its
  // commit (ADR-0024, decision 8).
  public async revokeOthersOfUser(
    { currentSessionId, userId }: { currentSessionId: string; userId: string },
    executor?: DatabaseExecutor,
  ): Promise<RevokedOthers> {
    const rows = await this.sessionRepository.deleteOthersOfUser(
      { exceptId: currentSessionId, userId },
      executor,
    );
    const now = Date.now();

    return {
      revoked: rows.filter((row) => row.expiresAt.getTime() > now).length,
      tokenHashes: rows.map((row) => row.tokenHash),
    };
  }

  // Writes the session's last use, at most every 5 minutes (ADR-0024,
  // decision 6). The session plugin calls it without waiting.
  public async touch(sessionId: string): Promise<void> {
    await this.sessionRepository.touch(sessionId);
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
export { type CreatedSession, type RevokedOthers, type UserSession };
