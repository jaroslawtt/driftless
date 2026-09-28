import {
  type DocumentAccessValue,
  type DocumentContent,
  DocumentRole,
} from "@shared/index";
import { and, count, desc, eq, exists, or, type SQL, sql } from "drizzle-orm";
// Model files, not barrels: the sharing barrel imports this package's.
import { documentMemberModel } from "../document-sharing/document-member.model";
import { userModel } from "../users/user.model";
import { DocumentEntity } from "./document.entity";
import { documentModel } from "./document.model";
import {
  type DocumentSharedSummaryObject,
  type DocumentSummaryObject,
} from "./libs/types/types";
import { type IRepository } from "~/libs/interfaces/interfaces";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

// Every read and write of a document is scoped by the caller as well as by
// id: its owner, or a member (ADR-0008, decision 5). A query can never
// reach a document the caller has no access to.
type AccessedDocument = {
  id: string;
  userId: string;
};

type UpdateParameters = AccessedDocument & {
  content: DocumentContent;
  excerpt: string;
  title: string;
  // The version the caller's copy started from.
  version: number;
};

type ListParameters = {
  limit: number;
  offset: number;
};

// The caller's membership of the row's document, joined on
// (document_id, user_id): the primary key serves it.
const membershipOf = (userId: string): SQL | undefined => {
  return and(
    eq(documentMemberModel.documentId, documentModel.id),
    eq(documentMemberModel.userId, userId),
  );
};

// The caller's access, next to a left join of their membership: `owner`
// for the owner, else the member's role. The owner never has a member row.
const accessOf = (userId: string): SQL<DocumentAccessValue> => {
  return sql<DocumentAccessValue>`case when ${documentModel.ownerId} = ${userId} then 'owner' else ${documentMemberModel.role} end`;
};

// The document with this id, when the caller owns it or is a member.
const accessibleBy = ({ id, userId }: AccessedDocument): SQL | undefined => {
  return and(
    eq(documentModel.id, id),
    or(
      eq(documentModel.ownerId, userId),
      eq(documentMemberModel.userId, userId),
    ),
  );
};

class DocumentRepository implements Pick<
  IRepository<DocumentEntity>,
  "create"
> {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  public async create(document: DocumentEntity): Promise<DocumentEntity> {
    const [row] = await this.client
      .insert(documentModel)
      .values(document.toNewObject())
      .returning();

    if (!row) {
      throw new Error("Inserting a document returned no row.");
    }

    return DocumentEntity.initialize(row);
  }

  // The document and the caller's access to it, or null when the caller is
  // neither its owner nor a member.
  public async findAccessible(
    accessed: AccessedDocument,
  ): Promise<null | { access: DocumentAccessValue; document: DocumentEntity }> {
    const [row] = await this.client
      .select({ document: documentModel, access: accessOf(accessed.userId) })
      .from(documentModel)
      .leftJoin(documentMemberModel, membershipOf(accessed.userId))
      .where(accessibleBy(accessed))
      .limit(1);

    return row
      ? {
          access: row.access,
          document: DocumentEntity.initialize(row.document),
        }
      : null;
  }

  // One page of an owner's documents, the most recently updated first. The
  // order follows the index (owner_id, updated_at DESC NULLS FIRST), so the
  // rows are read in index order with no full sort. `id` breaks ties between
  // equal timestamps, so pages never swap rows between requests; PostgreSQL
  // does that as an Incremental Sort inside each group of equal
  // `updated_at` (Presorted Key: updated_at).
  // Only the list columns: `content` (up to 1 MiB of JSON per row) is never
  // read for a list. `executor` lets the page and countOwned share one
  // snapshot inside the caller's transaction.
  public async findOwnedPage(
    { limit, offset, ownerId }: ListParameters & { ownerId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<DocumentSummaryObject[]> {
    return await executor
      .select({
        id: documentModel.id,
        title: documentModel.title,
        excerpt: documentModel.excerpt,
        version: documentModel.version,
        createdAt: documentModel.createdAt,
        updatedAt: documentModel.updatedAt,
      })
      .from(documentModel)
      .where(eq(documentModel.ownerId, ownerId))
      .orderBy(desc(documentModel.updatedAt), desc(documentModel.id))
      .limit(limit)
      .offset(offset);
  }

  public async countOwned(
    ownerId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(documentModel)
      .where(eq(documentModel.ownerId, ownerId));

    return row?.total ?? 0;
  }

  // One page of the documents the user is a member of, in the order of
  // findOwnedPage, with each owner's email and the user's role. The
  // members index (user_id) finds the rows; the sort runs over them.
  // Never `content`.
  public async findSharedPage(
    { limit, offset, userId }: ListParameters & { userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<DocumentSharedSummaryObject[]> {
    return await executor
      .select({
        id: documentModel.id,
        title: documentModel.title,
        excerpt: documentModel.excerpt,
        version: documentModel.version,
        createdAt: documentModel.createdAt,
        updatedAt: documentModel.updatedAt,
        ownerEmail: userModel.email,
        access: documentMemberModel.role,
      })
      .from(documentMemberModel)
      .innerJoin(
        documentModel,
        eq(documentModel.id, documentMemberModel.documentId),
      )
      .innerJoin(userModel, eq(userModel.id, documentModel.ownerId))
      .where(eq(documentMemberModel.userId, userId))
      .orderBy(desc(documentModel.updatedAt), desc(documentModel.id))
      .limit(limit)
      .offset(offset);
  }

  public async countShared(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(documentMemberModel)
      .where(eq(documentMemberModel.userId, userId));

    return row?.total ?? 0;
  }

  // The stored version and the caller's access, or null when the caller has
  // no access to such a document.
  public async findAccessibleVersion(
    accessed: AccessedDocument,
  ): Promise<null | { access: DocumentAccessValue; version: number }> {
    const [row] = await this.client
      .select({
        version: documentModel.version,
        access: accessOf(accessed.userId),
      })
      .from(documentModel)
      .leftJoin(documentMemberModel, membershipOf(accessed.userId))
      .where(accessibleBy(accessed))
      .limit(1);

    return row ?? null;
  }

  // One conditional UPDATE: the access check, the version check and the
  // write are the same statement, so two saves from one version cannot both
  // pass (the second waits for the first's row lock, then sees the raised
  // version and matches nothing), and no read comes before the write. Only
  // the owner or an editor matches. Returns null when no row matched: a
  // missing or inaccessible id, a viewer, or a stale version; the caller
  // tells them apart.
  public async updateIfVersion({
    content,
    excerpt,
    id,
    title,
    userId,
    version,
  }: UpdateParameters): Promise<DocumentEntity | null> {
    const [row] = await this.client
      .update(documentModel)
      .set({
        content,
        excerpt,
        title,
        version: sql`${documentModel.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(documentModel.id, id),
          or(
            eq(documentModel.ownerId, userId),
            exists(
              this.client
                .select({ one: sql`1` })
                .from(documentMemberModel)
                .where(
                  and(
                    membershipOf(userId),
                    eq(documentMemberModel.role, DocumentRole.EDITOR),
                  ),
                ),
            ),
          ),
          eq(documentModel.version, version),
        ),
      )
      .returning();

    return row ? DocumentEntity.initialize(row) : null;
  }
}

export { DocumentRepository };
