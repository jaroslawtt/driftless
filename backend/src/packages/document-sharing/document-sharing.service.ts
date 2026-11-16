import {
  DocumentAccess,
  DocumentRole,
  type DocumentMemberResponseDto,
  type DocumentRoleValue,
  type DocumentSharingResponseDto,
  type ShareLinkJoinResponseDto,
  type ShareLinkResponseDto,
} from "@shared/index";
import { z } from "zod";
import { type DocumentSharingRepository } from "./document-sharing.repository";
import {
  DocumentMemberNotFoundError,
  ShareLinkNotFoundError,
} from "./libs/exceptions/exceptions";
import {
  type DocumentAccessGrant,
  type IDocumentAccessGrantListener,
  type IDocumentAccessListener,
} from "./libs/interfaces/interfaces";
import { type DocumentMemberObject } from "./libs/types/types";
import { notifyDetached } from "~/libs/helpers/helpers";
import { type Token } from "~/libs/packages/token/token";
import { type DocumentRepository } from "~/packages/documents/document.repository";
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
} from "~/packages/documents/libs/exceptions/exceptions";

type Constructor = {
  documentRepository: Pick<DocumentRepository, "findAccessibleVersion">;
  documentSharingRepository: Pick<
    DocumentSharingRepository,
    | "deleteLink"
    | "deleteMember"
    | "findLink"
    | "findLinkDocument"
    | "findMembers"
    | "join"
    | "replaceToken"
    | "updateMemberRole"
    | "upsertLink"
  >;
  token: Pick<Token, "generate">;
};

// The owner's document: `userId` is the caller.
type OwnedDocument = {
  documentId: string;
  userId: string;
};

type MemberChange = OwnedDocument & {
  // The member's user id, as the request names it.
  memberId: string;
};

const NO_ACCESS_LISTENER: IDocumentAccessListener = {
  onMemberRemoved: () => {},
  onRoleChanged: () => {},
};

const NO_ACCESS_GRANT_LISTENER: IDocumentAccessGrantListener = {
  onDocumentAccessGranted: () => {},
};

// A first access or a higher effective role (ADR-0021, decision 3.1): the
// only changes that notify. A lowered, an unchanged role and a removal do not.
const isGrant = ({
  previousRole,
  role,
}: {
  previousRole: DocumentRoleValue | null;
  role: DocumentRoleValue;
}): boolean =>
  previousRole === null ||
  (previousRole === DocumentRole.VIEWER && role === DocumentRole.EDITOR);

// A member id that is not a UUID names no member; the query is not run.
const memberIdSchema = z.guid();

const toMemberResponse = ({
  joinedAt,
  spaceId,
  spaceName,
  ...member
}: DocumentMemberObject): DocumentMemberResponseDto => {
  return {
    ...member,
    space:
      spaceId === null || spaceName === null
        ? null
        : { id: spaceId, name: spaceName },
    joinedAt: joinedAt.toISOString(),
  };
};

// Share links and members (ADR-0008). Knows nothing about HTTP. Every
// method but join is the owner's alone: a caller with no access to the
// document rejects with DocumentNotFoundError, a member with
// DocumentForbiddenError.
class DocumentSharingService {
  private accessGrantListener: IDocumentAccessGrantListener =
    NO_ACCESS_GRANT_LISTENER;

  private accessListener: IDocumentAccessListener = NO_ACCESS_LISTENER;

  private readonly documentRepository: Constructor["documentRepository"];

  private readonly documentSharingRepository: Constructor["documentSharingRepository"];

  private readonly token: Constructor["token"];

  public constructor({
    documentRepository,
    documentSharingRepository,
    token,
  }: Constructor) {
    this.documentRepository = documentRepository;
    this.documentSharingRepository = documentSharingRepository;
    this.token = token;
  }

  // Called once, by the collaboration barrel with its room registry
  // (ADR-0010, decision 10): role changes and removals close the member's
  // open connections. A setter, so document-sharing never imports
  // collaboration.
  public setAccessListener(listener: IDocumentAccessListener): void {
    this.accessListener = listener;
  }

  // Called once, by the notifications barrel (ADR-0021, decision 3.1): a
  // first access or a raised role is told after the commit, never awaited.
  public setAccessGrantListener(listener: IDocumentAccessGrantListener): void {
    this.accessGrantListener = listener;
  }

  public async find(owned: OwnedDocument): Promise<DocumentSharingResponseDto> {
    await this.assertOwner(owned);

    const [link, members] = await Promise.all([
      this.documentSharingRepository.findLink(owned.documentId),
      this.documentSharingRepository.findMembers(owned.documentId),
    ]);

    return {
      link,
      members: members.map((member) => toMemberResponse(member)),
    };
  }

  // Creates the link or changes its role; an existing link keeps its token.
  public async setLink({
    role,
    ...owned
  }: OwnedDocument & {
    role: DocumentRoleValue;
  }): Promise<ShareLinkResponseDto> {
    await this.assertOwner(owned);

    return await this.documentSharingRepository.upsertLink({
      documentId: owned.documentId,
      role,
      token: this.token.generate(),
    });
  }

  // A new token for the link: the old one stops joining; members stay.
  public async regenerateLink(
    owned: OwnedDocument,
  ): Promise<ShareLinkResponseDto> {
    await this.assertOwner(owned);

    const link = await this.documentSharingRepository.replaceToken({
      documentId: owned.documentId,
      token: this.token.generate(),
    });

    if (link === null) {
      throw new ShareLinkNotFoundError();
    }

    return link;
  }

  // Disables the link: nobody joins by it again; members stay.
  public async deleteLink(owned: OwnedDocument): Promise<void> {
    await this.assertOwner(owned);
    await this.documentSharingRepository.deleteLink(owned.documentId);
  }

  public async updateMember({
    memberId,
    role,
    ...owned
  }: MemberChange & {
    role: DocumentRoleValue;
  }): Promise<DocumentMemberResponseDto> {
    await this.assertOwner(owned);

    const updated = memberIdSchema.safeParse(memberId).success
      ? await this.documentSharingRepository.updateMemberRole({
          documentId: owned.documentId,
          role,
          userId: memberId,
        })
      : null;

    if (updated === null) {
      throw new DocumentMemberNotFoundError();
    }

    const { member, previousRole } = updated;

    this.accessListener.onRoleChanged({
      documentId: owned.documentId,
      role: member.role,
      userId: memberId,
    });
    this.notifyGrant({
      documentId: owned.documentId,
      actorId: owned.userId,
      previousRole,
      role: member.role,
      userId: memberId,
    });

    return toMemberResponse(member);
  }

  // Removes the member's own role; a user who is not one is left as is. A
  // member of the document's space keeps access through the space.
  public async deleteMember({
    memberId,
    ...owned
  }: MemberChange): Promise<void> {
    await this.assertOwner(owned);

    if (memberIdSchema.safeParse(memberId).success) {
      const kept = await this.documentSharingRepository.deleteMember({
        documentId: owned.documentId,
        userId: memberId,
      });
      // The owner is never a member and keeps their access: their own
      // connections stay whatever the request names.
      if (memberId === owned.userId) {
        return;
      }

      // A member of the document's space keeps the space's role
      // (ADR-0020, decision 1): the connections learn that role, not a
      // removal.
      if (kept === null) {
        this.accessListener.onMemberRemoved({
          documentId: owned.documentId,
          userId: memberId,
        });
      } else {
        this.accessListener.onRoleChanged({
          documentId: owned.documentId,
          role: kept,
          userId: memberId,
        });
      }
    }
  }

  // Makes the user a member of the link's document (ADR-0008, decision 3).
  // The owner joins nothing and is told `owner`.
  public async join({
    token,
    userId,
  }: {
    token: string;
    userId: string;
  }): Promise<ShareLinkJoinResponseDto> {
    const joined = await this.documentSharingRepository.join({
      token,
      userId,
    });

    if (joined !== null) {
      // A link may raise a member's role (never lower it): their open
      // connections then take a new ticket with it.
      this.accessListener.onRoleChanged({
        documentId: joined.documentId,
        role: joined.role,
        userId,
      });
      this.notifyGrant({
        documentId: joined.documentId,
        actorId: joined.ownerId,
        previousRole: joined.previousRole,
        role: joined.role,
        userId,
      });

      return { documentId: joined.documentId, access: joined.role };
    }

    // Nothing was written: no link has the token, or the user owns the
    // document.
    const link = await this.documentSharingRepository.findLinkDocument(token);

    if (link?.ownerId !== userId) {
      throw new ShareLinkNotFoundError();
    }

    return { documentId: link.documentId, access: DocumentAccess.OWNER };
  }

  private notifyGrant(grant: DocumentAccessGrant): void {
    if (!isGrant(grant)) return;

    notifyDetached("Telling a document access grant failed", () =>
      this.accessGrantListener.onDocumentAccessGranted(grant),
    );
  }

  private async assertOwner({
    documentId,
    userId,
  }: OwnedDocument): Promise<void> {
    const found = await this.documentRepository.findAccessibleVersion({
      id: documentId,
      userId,
    });

    if (found === null) {
      throw new DocumentNotFoundError();
    }

    if (found.access !== DocumentAccess.OWNER) {
      throw new DocumentForbiddenError();
    }
  }
}

export { DocumentSharingService };
