import { DocumentRole, type DocumentRoleValue } from "@shared/index";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { documentMemberModel } from "./document-member.model";
import { documentShareLinkModel } from "./document-share-link.model";
import {
  type DocumentMemberObject,
  type ShareLinkObject,
} from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { documentModel } from "~/packages/documents/document.model";
import { spaceModel } from "~/packages/spaces/space.model";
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
  // (document_id, user_id) finds them. A member of the document's space
  // carries the space (`space`), the source of the role besides `directRole`
  // (ADR-0020, decision 1).
  public async findMembers(
    documentId: string,
  ): Promise<DocumentMemberObject[]> {
    return await this.selectMembers()
      .where(eq(documentMemberModel.documentId, documentId))
      .orderBy(
        asc(documentMemberModel.createdAt),
        asc(documentMemberModel.userId),
      );
  }

  private selectMembers() {
    return this.client
      .select({
        userId: documentMemberModel.userId,
        email: userModel.email,
        role: documentMemberModel.role,
        directRole: documentMemberModel.directRole,
        spaceId: sql<
          null | string
        >`case when ${documentMemberModel.spaceRole} is not null then ${spaceModel.id} end`,
        spaceName: sql<
          null | string
        >`case when ${documentMemberModel.spaceRole} is not null then ${spaceModel.name} end`,
        joinedAt: documentMemberModel.createdAt,
      })
      .from(documentMemberModel)
      .innerJoin(userModel, eq(userModel.id, documentMemberModel.userId))
      .leftJoin(
        documentModel,
        eq(documentModel.id, documentMemberModel.documentId),
      )
      .leftJoin(spaceModel, eq(spaceModel.id, documentModel.spaceId));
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

  // The member with the new direct role, or null when the user is not a
  // member (ADR-0020, decision 1). The role of the space is kept: the
  // effective `role` is the higher of the two sources, so a member of the
  // space who is made a viewer here and an editor there stays an editor.
  // `previousRole` is the effective role before the statement, read with
  // `old.role` in the same one (ADR-0021, decision 3.1), so a change of the
  // direct role that leaves the effective one is no raise.
  public async updateMemberRole({
    documentId,
    role,
    userId,
  }: Member & {
    role: DocumentRoleValue;
  }): Promise<{
    member: DocumentMemberObject;
    previousRole: DocumentRoleValue;
  } | null> {
    const [row] = await this.client
      .update(documentMemberModel)
      .set({
        directRole: role,
        role: sql`case when ${role} = ${DocumentRole.EDITOR} or ${documentMemberModel.spaceRole} = ${DocumentRole.EDITOR} then ${DocumentRole.EDITOR} else ${DocumentRole.VIEWER} end`,
      })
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
        previousRole: sql<DocumentRoleValue>`old.role`,
      });

    if (row === undefined) {
      return null;
    }

    const [member] = await this.selectMembers().where(
      and(
        eq(documentMemberModel.documentId, documentId),
        eq(documentMemberModel.userId, userId),
      ),
    );

    return member === undefined
      ? null
      : { member, previousRole: row.previousRole };
  }

  // Clears the member's direct role (ADR-0020, decision 1). A member of the
  // document's space keeps the row with the space's role, which is returned;
  // a row with no other source is deleted and null is returned.
  public async deleteMember({
    documentId,
    userId,
  }: Member): Promise<DocumentRoleValue | null> {
    const [kept] = await this.client
      .update(documentMemberModel)
      .set({ directRole: null, role: documentMemberModel.spaceRole })
      .where(
        and(
          eq(documentMemberModel.documentId, documentId),
          eq(documentMemberModel.userId, userId),
          isNotNull(documentMemberModel.spaceRole),
        ),
      )
      .returning({ role: documentMemberModel.role });

    if (kept !== undefined) {
      return kept.role;
    }

    await this.client
      .delete(documentMemberModel)
      .where(
        and(
          eq(documentMemberModel.documentId, documentId),
          eq(documentMemberModel.userId, userId),
        ),
      );

    return null;
  }

  // Joins the user to the document of the link with `token` (ADR-0008,
  // decision 3), in one statement under the parent document lock: a new member gets the link's role, a
  // member keeps the higher of their role and the link's, so a link never
  // lowers a role. Returns null and writes nothing when no link has the
  // token, the user owns the document or it is in Trash (ADR-0011,
  // decision 3: its link opens nothing until it is restored).
  // `previousRole` is the effective role before the statement (null for a new
  // member) and `ownerId` the document's owner, both from the same statement
  // (ADR-0021, decision 3.1): `old.role` of the RETURNING clause, and the
  // locked document's owner through a subselect (a CTE column is not in scope
  // of an INSERT's RETURNING otherwise).
  public async join({
    token,
    userId,
  }: {
    token: string;
    userId: string;
  }): Promise<
    | (Pick<Member, "documentId"> & {
        ownerId: string;
        previousRole: DocumentRoleValue | null;
        role: DocumentRoleValue;
      })
    | null
  > {
    const rows = await this.client.execute<{
      documentId: string;
      ownerId: string;
      previousRole: DocumentRoleValue | null;
      role: DocumentRoleValue;
    }>(sql`
      with locked_document as materialized (
        select ${documentModel.id} as id, ${documentModel.lastHistorySequence} as sequence,
          ${documentShareLinkModel.role} as role, ${documentModel.ownerId} as owner_id
        from ${documentModel}
        inner join ${documentShareLinkModel} on ${documentModel.id} = ${documentShareLinkModel.documentId}
        where ${documentShareLinkModel.token} = ${token}
          and ${documentModel.ownerId} <> ${userId}::uuid
          and ${documentModel.trashedAt} is null
        for update of ${documentModel}
      )
      insert into ${documentMemberModel} (document_id, user_id, role, direct_role, history_floor)
      select id, ${userId}::uuid, role, role, sequence + 1 from locked_document
      on conflict (document_id, user_id) do update
        set direct_role = case
          when ${documentMemberModel}.direct_role = ${DocumentRole.EDITOR}
            or excluded.direct_role = ${DocumentRole.EDITOR}
          then ${DocumentRole.EDITOR}
          else ${DocumentRole.VIEWER}
        end,
        role = case
          when ${documentMemberModel}.role = ${DocumentRole.EDITOR}
            or excluded.role = ${DocumentRole.EDITOR}
          then ${DocumentRole.EDITOR}
          else ${DocumentRole.VIEWER}
        end
      returning document_id as "documentId", old.role as "previousRole", role,
        (select owner_id from locked_document) as "ownerId"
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
