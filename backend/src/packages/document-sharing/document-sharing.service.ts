import {
  DocumentAccess,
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
import { type DocumentMemberObject } from "./libs/types/types";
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

// A member id that is not a UUID names no member; the query is not run.
const memberIdSchema = z.guid();

const toMemberResponse = ({
  joinedAt,
  ...member
}: DocumentMemberObject): DocumentMemberResponseDto => {
  return { ...member, joinedAt: joinedAt.toISOString() };
};

// Share links and members (ADR-0008). Knows nothing about HTTP. Every
// method but join is the owner's alone: a caller with no access to the
// document rejects with DocumentNotFoundError, a member with
// DocumentForbiddenError.
class DocumentSharingService {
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

    const member = memberIdSchema.safeParse(memberId).success
      ? await this.documentSharingRepository.updateMemberRole({
          documentId: owned.documentId,
          role,
          userId: memberId,
        })
      : null;

    if (member === null) {
      throw new DocumentMemberNotFoundError();
    }

    return toMemberResponse(member);
  }

  // Removes the member; a user who is not one is left as is.
  public async deleteMember({
    memberId,
    ...owned
  }: MemberChange): Promise<void> {
    await this.assertOwner(owned);

    if (memberIdSchema.safeParse(memberId).success) {
      await this.documentSharingRepository.deleteMember({
        documentId: owned.documentId,
        userId: memberId,
      });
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
