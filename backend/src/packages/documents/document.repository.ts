import { type DocumentAccessValue, type DocumentContent } from "@shared/index";
import { and, count, desc, eq, isNull, or, type SQL, sql } from "drizzle-orm";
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

type CollaborationStateParameters = {
  content: DocumentContent;
  excerpt: string;
  id: string;
  // The version the room read, for its first write of a document with no
  // state yet; null for every later write.
  initialVersion: null | number;
  // null for a protocol that keeps no state of its own.
  state: null | Uint8Array;
  title: string;
  updatedAt: Date;
};

type ListParameters = {
  limit: number;
  offset: number;
};

// Every column a document answer needs, without collaboration_state: the
// Y.Doc state (about as large as the content) is read only by the
// collaboration room (findAccessibleCollaborationState).
const documentColumns = {
  id: documentModel.id,
  ownerId: documentModel.ownerId,
  title: documentModel.title,
  excerpt: documentModel.excerpt,
  content: documentModel.content,
  version: documentModel.version,
  createdAt: documentModel.createdAt,
  updatedAt: documentModel.updatedAt,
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

  // `collaborationState`: the new document's Y.Doc (ADR-0010, decision 6),
  // written in the same INSERT; null leaves the room to build it from the
  // content when it first opens the document.
  public async create(
    document: DocumentEntity,
    collaborationState: null | Uint8Array = null,
  ): Promise<DocumentEntity> {
    const [row] = await this.client
      .insert(documentModel)
      .values({ ...document.toNewObject(), collaborationState })
      .returning(documentColumns);

    if (!row) {
      throw new Error("Inserting a document returned no row.");
    }

    return DocumentEntity.initialize(row);
  }

  // A new document created from the draft `draftId` (ticket
  // collaboration-debt/02), once per owner: the INSERT skips a row whose
  // (owner_id, draft_id) is taken, and the document already made from
  // that draft is read instead. `isCreated` says which. ON CONFLICT names
  // the partial unique index's columns and predicate; a concurrent INSERT
  // of the same pair waits for the other to commit and then skips, so the
  // read that follows finds that row.
  public async createForDraft({
    collaborationState,
    document,
    draftId,
  }: {
    collaborationState: Uint8Array;
    document: DocumentEntity;
    draftId: string;
  }): Promise<{ document: DocumentEntity; isCreated: boolean }> {
    const [inserted] = await this.client
      .insert(documentModel)
      .values({ ...document.toNewObject(), collaborationState, draftId })
      .onConflictDoNothing({
        target: [documentModel.ownerId, documentModel.draftId],
        where: sql`${documentModel.draftId} is not null`,
      })
      .returning(documentColumns);

    if (inserted) {
      return { document: DocumentEntity.initialize(inserted), isCreated: true };
    }

    const { ownerId } = document.toNewObject();
    const [existing] = await this.client
      .select(documentColumns)
      .from(documentModel)
      .where(
        and(
          eq(documentModel.ownerId, ownerId),
          eq(documentModel.draftId, draftId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new Error(
        "A document's draft id conflicted, but no document has it.",
      );
    }

    return { document: DocumentEntity.initialize(existing), isCreated: false };
  }

  // The document and the caller's access to it, or null when the caller is
  // neither its owner nor a member.
  public async findAccessible(
    accessed: AccessedDocument,
  ): Promise<null | { access: DocumentAccessValue; document: DocumentEntity }> {
    const [row] = await this.client
      .select({
        document: documentColumns,
        access: accessOf(accessed.userId),
      })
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

  // What a collaboration room opens a document from (ADR-0010, decisions 5
  // and 6): its content, its version and its Y.Doc state, null for a
  // document no room has written yet. Scoped by access like every read.
  public async findAccessibleCollaborationState(
    accessed: AccessedDocument,
  ): Promise<null | {
    access: DocumentAccessValue;
    content: DocumentContent;
    state: null | Uint8Array;
    version: number;
  }> {
    const [row] = await this.client
      .select({
        access: accessOf(accessed.userId),
        content: documentModel.content,
        state: documentModel.collaborationState,
        version: documentModel.version,
      })
      .from(documentModel)
      .leftJoin(documentMemberModel, membershipOf(accessed.userId))
      .where(accessibleBy(accessed))
      .limit(1);

    return row ?? null;
  }

  // One write of a collaboration room: the Y.Doc state and the content,
  // title and excerpt derived from it, the version raised by one and
  // updated_at the time of the room's last change, in one UPDATE. Not
  // scoped by a caller: the room checked each connection's access when it
  // joined. A room's first write of a document with no state yet (one
  // saved before Yjs) carries the version the room read (`initialVersion`)
  // and matches only while the row still has no state and that version:
  // any other write in between wins, and the answer is `conflict`
  // (ADR-0010, «Уточнение 2026-10-06»). `missing`: the document no longer
  // exists.
  public async saveCollaborationState({
    content,
    excerpt,
    id,
    initialVersion,
    state,
    title,
    updatedAt,
  }: CollaborationStateParameters): Promise<"conflict" | "missing" | "saved"> {
    const rows = await this.client
      .update(documentModel)
      .set({
        collaborationState: state,
        content,
        excerpt,
        title,
        version: sql`${documentModel.version} + 1`,
        updatedAt,
      })
      .where(
        initialVersion === null
          ? eq(documentModel.id, id)
          : and(
              eq(documentModel.id, id),
              isNull(documentModel.collaborationState),
              eq(documentModel.version, initialVersion),
            ),
      )
      .returning({ id: documentModel.id });

    if (rows.length > 0) {
      return "saved";
    }

    if (initialVersion === null) {
      return "missing";
    }

    const [row] = await this.client
      .select({ id: documentModel.id })
      .from(documentModel)
      .where(eq(documentModel.id, id));

    return row === undefined ? "missing" : "conflict";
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
  // no access to such a document: the collaboration ticket and the sharing
  // routes read the caller's role with it.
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
}

export { DocumentRepository };
