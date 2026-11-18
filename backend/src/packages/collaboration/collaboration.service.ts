import {
  COLLABORATION_PROTOCOL_VERSION,
  CollaborationCloseCode,
  type CollaborationTicketResponseDto,
} from "@shared/index";
import { CollaborationTicketRefusedError } from "./libs/exceptions/exceptions";
import { type CollaborationTicketStore } from "./libs/packages/ticket-store/ticket-store";
import {
  type CollaborationConnectionData,
  type CollaborationTicketGrant,
} from "./libs/types/types";
import { type Token } from "~/libs/packages/token/token";
import {
  type DocumentRepository,
  DocumentNotFoundError,
} from "~/packages/documents/documents";
import { type SessionRepository } from "~/packages/sessions/session.repository";
import { type UserAvatarRepository } from "~/packages/users/users";

type Constructor = {
  documentRepository: Pick<DocumentRepository, "findAccessibleVersion">;
  // The one Origin a websocket upgrade may come from (FRONTEND_ORIGIN).
  frontendOrigin: string;
  // The server's document schema version (getDocumentSchemaVersion).
  schemaVersion: string;
  sessionRepository: Pick<SessionRepository, "findValidByTokenHash">;
  // Strict mode (ADR-0017, decision 6): only the generation-aware protocol
  // is admitted. Off, a client without a protocol version is admitted too.
  strictProtocol?: boolean;
  tickets: Pick<CollaborationTicketStore, "issue" | "redeem">;
  token: Pick<Token, "hash">;
  // The avatar version a ticket carries into presence (ADR-0024, decision
  // 10).
  userAvatarRepository: Pick<UserAvatarRepository, "findVersion">;
};

type AdmitParameters = {
  documentId: string;
  origin: null | string;
  protocol: string;
  ticket: null | string;
};

// Why an upgrade is refused before it happens: a foreign Origin, a ticket
// that admits to nothing (unknown, used, expired, for another document, or
// its session ended), or no access to the document.
type AdmissionRefusal = "forbidden-origin" | "invalid-ticket" | "not-found";

type Admission =
  | { data: CollaborationConnectionData; status: "admitted" }
  | { reason: AdmissionRefusal; status: "refused" };

// Who may open a document's websocket room (ADR-0010, decisions 3 and 4).
// Knows nothing about HTTP or Bun: the controllers map its answers.
class CollaborationService {
  private readonly documentRepository: Constructor["documentRepository"];

  private readonly frontendOrigin: string;

  private readonly schemaVersion: string;

  private readonly sessionRepository: Constructor["sessionRepository"];

  private readonly strictProtocol: boolean;

  private readonly tickets: Constructor["tickets"];

  private readonly token: Constructor["token"];

  private readonly userAvatarRepository: Constructor["userAvatarRepository"];

  public constructor({
    documentRepository,
    frontendOrigin,
    schemaVersion,
    sessionRepository,
    strictProtocol = false,
    tickets,
    token,
    userAvatarRepository,
  }: Constructor) {
    this.userAvatarRepository = userAvatarRepository;
    this.strictProtocol = strictProtocol;
    this.documentRepository = documentRepository;
    this.frontendOrigin = frontendOrigin;
    this.schemaVersion = schemaVersion;
    this.sessionRepository = sessionRepository;
    this.tickets = tickets;
    this.token = token;
  }

  // Everything the upgrade checks, in order: the Origin, the ticket (spent
  // here whatever follows), the session it was issued for, and the access
  // and role read from the database again, since they may have changed
  // since the ticket. A client built with another document schema is
  // admitted with SCHEMA_MISMATCH as its close code, so it learns why; one
  // whose role changed since its ticket, with ROLE_CHANGED: its tab still
  // holds the editor of the old role, and as a viewer admitted with an
  // editor's tab it would wait for acks that never come.
  public async admit({
    documentId,
    origin,
    protocol,
    ticket,
  }: AdmitParameters): Promise<Admission> {
    if (origin !== this.frontendOrigin) {
      return { reason: "forbidden-origin", status: "refused" };
    }

    const grant = ticket === null ? null : this.tickets.redeem(ticket);

    if (grant?.documentId !== documentId) {
      return { reason: "invalid-ticket", status: "refused" };
    }

    const session = await this.sessionRepository.findValidByTokenHash({
      now: new Date(),
      tokenHash: grant.sessionTokenHash,
    });

    if (session?.toObject().userId !== grant.userId) {
      return { reason: "invalid-ticket", status: "refused" };
    }

    // Before the read: a change committed while it runs, or after it and
    // before Bun opens the connection, is caught at join (the registry
    // compares the times). performance.now(), the registry's clock:
    // monotonic, so a step of the system clock back cannot place a later
    // change before this read (ticket collaboration-debt/04).
    const accessReadAt = performance.now();
    const found = await this.documentRepository.findAccessibleVersion({
      id: documentId,
      userId: grant.userId,
    });

    if (found === null) {
      return { reason: "not-found", status: "refused" };
    }

    return {
      status: "admitted",
      data: {
        accessReadAt,
        avatarVersion: grant.avatarVersion,
        closeCode: this.getCloseCode(grant, found),
        documentId,
        generation: grant.generation,
        protocol,
        role: found.access,
        sessionTokenHash: grant.sessionTokenHash,
        userId: grant.userId,
        userName: grant.userName,
      },
    };
  }

  // A ticket for the caller's own session, when the caller owns the
  // document or is a member; DocumentNotFoundError otherwise, the same 404
  // as every route of a document the caller cannot reach (ADR-0008,
  // decision 5).
  public async issueTicket({
    documentId,
    expectedGeneration,
    protocolVersion,
    schemaVersion,
    sessionToken,
    userId,
    userName,
  }: {
    documentId: string;
    expectedGeneration?: string | undefined;
    protocolVersion?: number | undefined;
    schemaVersion: string;
    sessionToken: string;
    userId: string;
    userName: string;
  }): Promise<CollaborationTicketResponseDto> {
    // A client that cannot speak the protocol is told so before anything
    // about the document: it could not use the answer anyway.
    if (
      this.strictProtocol &&
      protocolVersion !== COLLABORATION_PROTOCOL_VERSION
    ) {
      throw new CollaborationTicketRefusedError("client-update-required");
    }

    // The avatar version is read with the access, as the name was with the
    // session: presence shows it from this ticket on (ADR-0024, decision 10).
    const [found, avatarVersion] = await Promise.all([
      this.documentRepository.findAccessibleVersion({
        id: documentId,
        userId,
      }),
      this.userAvatarRepository.findVersion(userId),
    ]);

    if (found === null) {
      throw new DocumentNotFoundError();
    }

    // The page's Y.Doc belongs to another generation than the document's
    // now: no ticket for it, so none of that Y.Doc reaches the new one.
    if (
      expectedGeneration !== undefined &&
      expectedGeneration !== found.generation
    ) {
      throw new CollaborationTicketRefusedError("generation-changed");
    }

    const { expiresAt, ticket } = this.tickets.issue({
      access: found.access,
      avatarVersion,
      documentId,
      generation: found.generation,
      protocolVersion: protocolVersion ?? null,
      schemaVersion,
      sessionTokenHash: this.token.hash(sessionToken),
      userId,
      userName,
    });

    return {
      ticket,
      expiresAt: expiresAt.toISOString(),
      access: found.access,
      userId,
      generation: found.generation,
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    };
  }

  // Why an admitted connection is closed at once, if it is: the client
  // does not speak the protocol the server requires, the document left the
  // generation the ticket was bound to (a restore between issue and
  // upgrade), its schema differs, or its role did.
  private getCloseCode(
    grant: CollaborationTicketGrant,
    found: { access: string; generation: string },
  ): null | number {
    if (
      this.strictProtocol &&
      grant.protocolVersion !== COLLABORATION_PROTOCOL_VERSION
    ) {
      return CollaborationCloseCode.CLIENT_UPDATE_REQUIRED;
    }

    if (grant.generation !== found.generation) {
      return CollaborationCloseCode.GENERATION_CHANGED;
    }

    if (grant.schemaVersion !== this.schemaVersion) {
      return CollaborationCloseCode.SCHEMA_MISMATCH;
    }

    return grant.access === found.access
      ? null
      : CollaborationCloseCode.ROLE_CHANGED;
  }
}

export { CollaborationService };
export { type Admission };
