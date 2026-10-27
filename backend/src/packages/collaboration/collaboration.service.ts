import {
  CollaborationCloseCode,
  type CollaborationTicketResponseDto,
} from "@shared/index";
import { type CollaborationTicketStore } from "./libs/packages/ticket-store/ticket-store";
import { type CollaborationConnectionData } from "./libs/types/types";
import { type Token } from "~/libs/packages/token/token";
import {
  type DocumentRepository,
  DocumentNotFoundError,
} from "~/packages/documents/documents";
import { type SessionRepository } from "~/packages/sessions/session.repository";

type Constructor = {
  documentRepository: Pick<DocumentRepository, "findAccessibleVersion">;
  // The one Origin a websocket upgrade may come from (FRONTEND_ORIGIN).
  frontendOrigin: string;
  // The server's document schema version (getDocumentSchemaVersion).
  schemaVersion: string;
  sessionRepository: Pick<SessionRepository, "findValidByTokenHash">;
  tickets: Pick<CollaborationTicketStore, "issue" | "redeem">;
  token: Pick<Token, "hash">;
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

  private readonly tickets: Constructor["tickets"];

  private readonly token: Constructor["token"];

  public constructor({
    documentRepository,
    frontendOrigin,
    schemaVersion,
    sessionRepository,
    tickets,
    token,
  }: Constructor) {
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
        closeCode:
          grant.schemaVersion === this.schemaVersion
            ? grant.access === found.access
              ? null
              : CollaborationCloseCode.ROLE_CHANGED
            : CollaborationCloseCode.SCHEMA_MISMATCH,
        documentId,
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
    schemaVersion,
    sessionToken,
    userId,
    userName,
  }: {
    documentId: string;
    schemaVersion: string;
    sessionToken: string;
    userId: string;
    userName: string;
  }): Promise<CollaborationTicketResponseDto> {
    const found = await this.documentRepository.findAccessibleVersion({
      id: documentId,
      userId,
    });

    if (found === null) {
      throw new DocumentNotFoundError();
    }

    const { expiresAt, ticket } = this.tickets.issue({
      access: found.access,
      documentId,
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
    };
  }
}

export { CollaborationService };
export { type Admission };
