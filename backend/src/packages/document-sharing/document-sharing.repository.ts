import { DocumentRole, type DocumentRoleValue } from "@shared/index";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { documentMemberModel } from "./document-member.model";
import { documentShareLinkModel } from "./document-share-link.model";
import {
  type DocumentMemberObject,
  type ShareLinkObject,
} from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

type Member = {
  documentId: string;
  userId: string;
};

const linkColumns = {
  token: documentShareLinkModel.token,
  role: documentShareLinkModel.role,
};

// Share links and members of documents (ADR-0008). The caller has checked
// that the user is the document's owner; only join works from a token
// alone, and it never writes a membership for the owner.
class DocumentSharingRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  public async findLink(documentId: string): Promise<null | ShareLinkObject> {
    const [row] = await this.client
      .select(linkColumns)
      .from(documentShareLinkModel)
      .where(eq(documentShareLinkModel.documentId, documentId))
      .limit(1);

    return row ?? null;
  }

  // The members in the order they joined; the primary key
  // (document_id, user_id) finds them.
  public async findMembers(
    documentId: string,
  ): Promise<DocumentMemberObject[]> {
    return await this.client
      .select({
        userId: documentMemberModel.userId,
        email: userModel.email,
        role: documentMemberModel.role,
        joinedAt: documentMemberModel.createdAt,
      })
      .from(documentMemberModel)
      .innerJoin(userModel, eq(userModel.id, documentMemberModel.userId))
      .where(eq(documentMemberModel.documentId, documentId))
      .orderBy(
        asc(documentMemberModel.createdAt),
        asc(documentMemberModel.userId),
      );
  }

  // Creates the link with `token`, or changes the role of the one there
  // and keeps its token (`token` is then unused). One statement, so two
  // owners' tabs cannot create two links.
  public async upsertLink({
    documentId,
    role,
    token,
  }: ShareLinkObject & { documentId: string }): Promise<ShareLinkObject> {
    const [row] = await this.client
      .insert(documentShareLinkModel)
      .values({ documentId, role, token })
      .onConflictDoUpdate({
        target: documentShareLinkModel.documentId,
        set: { role },
      })
      .returning(linkColumns);

    if (!row) {
      throw new Error("Upserting a share link returned no row.");
    }

    return row;
  }

  // A new token for the existing link, its role kept; null with no link.
  public async replaceToken({
    documentId,
    token,
  }: {
    documentId: string;
    token: string;
  }): Promise<null | ShareLinkObject> {
    const [row] = await this.client
      .update(documentShareLinkModel)
      .set({ token })
      .where(eq(documentShareLinkModel.documentId, documentId))
      .returning(linkColumns);

    return row ?? null;
  }

  public async deleteLink(documentId: string): Promise<void> {
    await this.client
      .delete(documentShareLinkModel)
      .where(eq(documentShareLinkModel.documentId, documentId));
  }

  // The member with the new role, or null when the user is not a member.
  public async updateMemberRole({
    documentId,
    role,
    userId,
  }: Member & {
    role: DocumentRoleValue;
  }): Promise<DocumentMemberObject | null> {
    const [row] = await this.client
      .update(documentMemberModel)
      .set({ role })
      .from(userModel)
      .where(
        and(
          eq(documentMemberModel.documentId, documentId),
          eq(documentMemberModel.userId, userId),
          eq(userModel.id, documentMemberModel.userId),
        ),
      )
      .returning({
        userId: documentMemberModel.userId,
        email: userModel.email,
        role: documentMemberModel.role,
        joinedAt: documentMemberModel.createdAt,
      });

    return row ?? null;
  }

  public async deleteMember({ documentId, userId }: Member): Promise<void> {
    await this.client
      .delete(documentMemberModel)
      .where(
        and(
          eq(documentMemberModel.documentId, documentId),
          eq(documentMemberModel.userId, userId),
        ),
      );
  }

  // Joins the user to the document of the link with `token` (ADR-0008,
  // decision 3), in one statement under the parent document lock: a new member gets the link's role, a
  // member keeps the higher of their role and the link's, so a link never
  // lowers a role. Returns null and writes nothing when no link has the
  // token, the user owns the document or it is in Trash (ADR-0011,
  // decision 3: its link opens nothing until it is restored).
  public async join({
    token,
    userId,
  }: {
    token: string;
    userId: string;
  }): Promise<
    (Pick<Member, "documentId"> & { role: DocumentRoleValue }) | null
  > {
    const rows = await this.client.execute<{
      documentId: string;
      role: DocumentRoleValue;
    }>(sql`
      with locked_document as materialized (
        select ${documentModel.id} as id, ${documentModel.lastHistorySequence} as sequence,
          ${documentShareLinkModel.role} as role
        from ${documentModel}
        inner join ${documentShareLinkModel} on ${documentModel.id} = ${documentShareLinkModel.documentId}
        where ${documentShareLinkModel.token} = ${token}
          and ${documentModel.ownerId} <> ${userId}::uuid
          and ${documentModel.trashedAt} is null
        for update of ${documentModel}
      )
      insert into ${documentMemberModel} (document_id, user_id, role, history_floor)
      select id, ${userId}::uuid, role, sequence + 1 from locked_document
      on conflict (document_id, user_id) do update
        set role = case
          when ${documentMemberModel}.role = ${DocumentRole.EDITOR}
            or excluded.role = ${DocumentRole.EDITOR}
          then ${DocumentRole.EDITOR}
          else ${DocumentRole.VIEWER}
        end
      returning document_id as "documentId", role
    `);

    return rows[0] ?? null;
  }

  // The document a token opens and its owner, or null for an unknown token
  // and for one whose document is in Trash (ADR-0011, decision 3).
  public async findLinkDocument(
    token: string,
  ): Promise<null | { documentId: string; ownerId: string }> {
    const [row] = await this.client
      .select({
        documentId: documentShareLinkModel.documentId,
        ownerId: documentModel.ownerId,
      })
      .from(documentShareLinkModel)
      .innerJoin(
        documentModel,
        eq(documentModel.id, documentShareLinkModel.documentId),
      )
      .where(
        and(
          eq(documentShareLinkModel.token, token),
          isNull(documentModel.trashedAt),
        ),
      )
      .limit(1);

    return row ?? null;
  }
}

export { DocumentSharingRepository };
