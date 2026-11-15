import { type DocumentContent, DocumentAccess } from "@shared/index";
import {
  and,
  count,
  desc,
  eq,
  gte,
  gt,
  inArray,
  lt,
  sql,
  sum,
} from "drizzle-orm";
import { documentMemberModel } from "../document-sharing/document-member.model";
import { documentModel } from "../documents/document.model";
import { getSearchVector } from "../documents/libs/helpers/get-document-search-fields/get-document-search-fields.helper";
import { documentVersionReservationModel } from "./document-version-reservation.model";
import { documentVersionRestoreOperationModel } from "./document-version-restore-operation.model";
import { DocumentVersionEntity } from "./document-version.entity";
import { documentVersionModel } from "./document-version.model";
import { DocumentVersionError } from "./libs/exceptions/exceptions";
import { type LockedDocument } from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type AccessedDocument = { documentId: string; userId: string };
const metadataColumns = {
  id: documentVersionModel.id,
  documentId: documentVersionModel.documentId,
  historySequence: documentVersionModel.historySequence,
  createdAt: documentVersionModel.createdAt,
  schemaVersion: documentVersionModel.schemaVersion,
  contentHash: documentVersionModel.contentHash,
  contentBytes: documentVersionModel.contentBytes,
  kind: documentVersionModel.kind,
  name: documentVersionModel.name,
  checkpointCreatorId: documentVersionModel.checkpointCreatorId,
  sourceGeneration: documentVersionModel.sourceGeneration,
};
class DocumentVersionRepository {
  private readonly client: DatabaseExecutor;
  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // Lock order: document, membership, version/reservation. Lifecycle, joins,
  // quota checks and history writes serialize on the same document row.
  public async withDocument<T>(
    { documentId, userId }: AccessedDocument,
    callback: (
      document: LockedDocument,
      repository: DocumentVersionRepository,
    ) => Promise<T>,
  ): Promise<T> {
    return await this.client.transaction(async (executor) => {
      const [row] = await executor
        .select({
          id: documentModel.id,
          ownerId: documentModel.ownerId,
          content: documentModel.content,
          generation: documentModel.generation,
          lastHistorySequence: documentModel.lastHistorySequence,
          version: documentModel.version,
          archivedAt: documentModel.archivedAt,
          trashedAt: documentModel.trashedAt,
        })
        .from(documentModel)
        .where(eq(documentModel.id, documentId))
        .for("update");
      if (row === undefined || row.trashedAt !== null)
        throw new DocumentVersionError("not-found");
      const [member] =
        row.ownerId === userId
          ? []
          : await executor
              .select({
                role: documentMemberModel.role,
                historyFloor: documentMemberModel.historyFloor,
                // Preserve PostgreSQL microseconds when identifying this membership.
                // Role changes keep created_at; deletion and rejoin allocate it anew.
                createdAt: sql<string>`${documentMemberModel.createdAt}::text`,
              })
              .from(documentMemberModel)
              .where(
                and(
                  eq(documentMemberModel.documentId, documentId),
                  eq(documentMemberModel.userId, userId),
                ),
              )
              .for("share");
      if (
        row.ownerId !== userId &&
        (member === undefined || row.archivedAt !== null)
      ) {
        throw new DocumentVersionError("not-found");
      }
      const access =
        row.ownerId === userId ? DocumentAccess.OWNER : member?.role;
      if (access === undefined) throw new DocumentVersionError("not-found");
      return await callback(
        {
          ...row,
          access,
          historyFloor: member?.historyFloor ?? 0,
          membershipCreatedAt: member?.createdAt ?? null,
        },
        new DocumentVersionRepository(executor),
      );
    });
  }

  // System writers (automatic capture): the document row is locked and the
  // callback runs in the transaction, with no caller access check. null when
  // the document no longer exists.
  public async withLockedDocument<T>(
    documentId: string,
    callback: (
      document: Pick<
        LockedDocument,
        "id" | "content" | "generation" | "lastHistorySequence"
      >,
      repository: DocumentVersionRepository,
    ) => Promise<T>,
  ): Promise<null | T> {
    return await this.client.transaction(async (executor) => {
      const [row] = await executor
        .select({
          id: documentModel.id,
          content: documentModel.content,
          generation: documentModel.generation,
          lastHistorySequence: documentModel.lastHistorySequence,
        })
        .from(documentModel)
        .where(eq(documentModel.id, documentId))
        .for("update");
      if (row === undefined) return null;
      return await callback(row, new DocumentVersionRepository(executor));
    });
  }

  public async latest(documentId: string) {
    const [row] = await this.client
      .select({
        contentHash: documentVersionModel.contentHash,
        createdAt: documentVersionModel.createdAt,
      })
      .from(documentVersionModel)
      .where(eq(documentVersionModel.documentId, documentId))
      .orderBy(desc(documentVersionModel.historySequence))
      .limit(1);
    return row ?? null;
  }

  // Cheap check without a lock or any JSON: the stored content was written
  // after the newest point, or there is no point at all.
  public async hasUnrecordedChanges(documentId: string): Promise<boolean> {
    const [row] = await this.client
      .select({
        updatedAt: documentModel.updatedAt,
        lastHistorySequence: documentModel.lastHistorySequence,
      })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    if (row === undefined) return false;
    if (row.lastHistorySequence === 0) return true;
    const latest = await this.latest(documentId);
    return latest === null || latest.createdAt < row.updatedAt;
  }

  // ADR-0017, decision 3: baseline and automatic points keep the newest
  // `count`, none older than `maxAgeMs`, `maxBytes` of JSON in total. Named,
  // before-restore and reserved points are never removed. Caller holds the
  // parent row lock.
  public async pruneAutomatic({
    documentId,
    limits,
    now,
  }: {
    documentId: string;
    limits: { count: number; maxAgeMs: number; maxBytes: number };
    now: Date;
  }): Promise<number> {
    const rows = await this.client
      .select({
        id: documentVersionModel.id,
        bytes: documentVersionModel.contentBytes,
        createdAt: documentVersionModel.createdAt,
      })
      .from(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          inArray(documentVersionModel.kind, ["baseline", "automatic"]),
        ),
      )
      .orderBy(desc(documentVersionModel.historySequence));
    const reserved = new Set(
      (
        await this.client
          .select({ id: documentVersionReservationModel.versionId })
          .from(documentVersionReservationModel)
          .where(
            and(
              eq(documentVersionReservationModel.documentId, documentId),
              gt(documentVersionReservationModel.expiresAt, now),
            ),
          )
      ).map(({ id }) => id),
    );
    const oldest = now.getTime() - limits.maxAgeMs;
    const doomed: string[] = [];
    let kept = 0;
    let bytes = 0;
    for (const row of rows) {
      const fits =
        kept < limits.count &&
        row.createdAt.getTime() >= oldest &&
        bytes + row.bytes <= limits.maxBytes;
      if (fits || reserved.has(row.id)) {
        kept += 1;
        bytes += row.bytes;
      } else doomed.push(row.id);
    }
    if (doomed.length === 0) return 0;
    await this.client
      .delete(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          inArray(documentVersionModel.id, doomed),
          inArray(documentVersionModel.kind, ["baseline", "automatic"]),
        ),
      );
    return doomed.length;
  }

  public async nextSequence(documentId: string): Promise<number> {
    const [row] = await this.client
      .update(documentModel)
      .set({
        lastHistorySequence: sql`${documentModel.lastHistorySequence} + 1`,
      })
      .where(
        and(
          eq(documentModel.id, documentId),
          lt(documentModel.lastHistorySequence, Number.MAX_SAFE_INTEGER),
        ),
      )
      .returning({ sequence: documentModel.lastHistorySequence });
    if (row === undefined) throw new DocumentVersionError("limit");
    return row.sequence;
  }

  public async create(
    value: typeof documentVersionModel.$inferInsert,
  ): Promise<DocumentVersionEntity> {
    const [row] = await this.client
      .insert(documentVersionModel)
      .values(value)
      .returning();
    if (row === undefined)
      throw new Error("Inserting a document version returned no row.");
    return DocumentVersionEntity.initialize(row);
  }

  public async find({
    documentId,
    versionId,
    historyFloor,
  }: {
    documentId: string;
    versionId: string;
    historyFloor: number;
  }): Promise<DocumentVersionEntity | null> {
    const [row] = await this.client
      .select()
      .from(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          eq(documentVersionModel.id, versionId),
          gte(documentVersionModel.historySequence, historyFloor),
        ),
      );
    return row === undefined ? null : DocumentVersionEntity.initialize(row);
  }

  // Metadata only: list requests never fetch historical JSON from PostgreSQL.
  public async list({
    documentId,
    historyFloor,
    before,
    pageSize,
  }: {
    documentId: string;
    historyFloor: number;
    before: string | undefined;
    pageSize: number;
  }) {
    return await this.client
      .select(metadataColumns)
      .from(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          gte(documentVersionModel.historySequence, historyFloor),
          before === undefined
            ? undefined
            : lt(documentVersionModel.historySequence, Number(before)),
        ),
      )
      .orderBy(desc(documentVersionModel.historySequence))
      .limit(pageSize + 1);
  }

  public async protectedUsage(documentId: string) {
    return await this.client
      .select({
        kind: documentVersionModel.kind,
        count: count(),
        bytes: sum(documentVersionModel.contentBytes),
      })
      .from(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          inArray(documentVersionModel.kind, ["named", "before-restore"]),
        ),
      )
      .groupBy(documentVersionModel.kind);
  }

  public async deleteProtected({
    documentId,
    versionId,
  }: {
    documentId: string;
    versionId: string;
  }): Promise<void> {
    const [reservation] = await this.client
      .select({ id: documentVersionReservationModel.id })
      .from(documentVersionReservationModel)
      .where(
        and(
          eq(documentVersionReservationModel.documentId, documentId),
          eq(documentVersionReservationModel.versionId, versionId),
          gt(documentVersionReservationModel.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (reservation !== undefined) throw new DocumentVersionError("reserved");
    await this.client
      .delete(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          eq(documentVersionModel.id, versionId),
          inArray(documentVersionModel.kind, ["named", "before-restore"]),
        ),
      );
  }

  // The selected version, locked against a concurrent delete or prune until
  // the restore's transaction ends. Caller holds the parent lock.
  public async findForUpdate({
    documentId,
    versionId,
  }: {
    documentId: string;
    versionId: string;
  }): Promise<DocumentVersionEntity | null> {
    const [row] = await this.client
      .select()
      .from(documentVersionModel)
      .where(
        and(
          eq(documentVersionModel.documentId, documentId),
          eq(documentVersionModel.id, versionId),
        ),
      )
      .for("update");
    return row === undefined ? null : DocumentVersionEntity.initialize(row);
  }

  // The stored result of a restore operation younger than `since`.
  public async findOperation({
    documentId,
    operationId,
    since,
  }: {
    documentId: string;
    operationId: string;
    since: Date;
  }) {
    const [row] = await this.client
      .select()
      .from(documentVersionRestoreOperationModel)
      .where(
        and(
          eq(documentVersionRestoreOperationModel.documentId, documentId),
          eq(documentVersionRestoreOperationModel.operationId, operationId),
          gt(documentVersionRestoreOperationModel.createdAt, since),
        ),
      );
    return row ?? null;
  }

  // Stores the result and drops this document's results past their
  // retention. Caller holds the parent lock, in the restore's transaction.
  public async insertOperation(
    value: typeof documentVersionRestoreOperationModel.$inferInsert,
    since: Date,
  ) {
    await this.client
      .delete(documentVersionRestoreOperationModel)
      .where(
        and(
          eq(documentVersionRestoreOperationModel.documentId, value.documentId),
          lt(documentVersionRestoreOperationModel.createdAt, since),
        ),
      );
    const [row] = await this.client
      .insert(documentVersionRestoreOperationModel)
      .values(value)
      .returning();
    if (row === undefined)
      throw new Error("Inserting a restore operation returned no row.");
    return row;
  }

  // The replacement itself: a new Yjs state with its content, title,
  // excerpt and edit time, a new generation and the write counter + 1, only
  // while the row is still in `generation`. Caller holds the parent lock.
  public async replaceState({
    content,
    documentId,
    excerpt,
    generation,
    searchText,
    searchTextHash,
    state,
    title,
    updatedAt,
  }: {
    content: DocumentContent;
    documentId: string;
    excerpt: string;
    generation: string;
    searchText: string;
    searchTextHash: string;
    state: Uint8Array;
    title: string;
    updatedAt: Date;
  }): Promise<string> {
    const [row] = await this.client
      .update(documentModel)
      .set({
        collaborationState: state,
        content,
        excerpt,
        generation: sql`gen_random_uuid()`,
        searchText,
        searchTextHash,
        searchVector: getSearchVector(title, searchText),
        title,
        updatedAt,
        version: sql`${documentModel.version} + 1`,
      })
      .where(
        and(
          eq(documentModel.id, documentId),
          eq(documentModel.generation, generation),
        ),
      )
      .returning({ generation: documentModel.generation });
    if (row === undefined) throw new DocumentVersionError("stale");
    return row.generation;
  }

  // Internal storage contract for future restore preparation. Call only on the
  // scoped repository handed to withDocument, while holding the parent lock.
  public async reserve({
    documentId,
    versionId,
    expiresAt,
  }: {
    documentId: string;
    versionId: string;
    expiresAt: Date;
  }): Promise<string> {
    const version = await this.find({ documentId, versionId, historyFloor: 0 });
    if (version === null) throw new DocumentVersionError("not-found");
    const [row] = await this.client
      .insert(documentVersionReservationModel)
      .values({ documentId, versionId, expiresAt })
      .returning({ id: documentVersionReservationModel.id });
    if (row === undefined)
      throw new Error("Inserting a version reservation returned no row.");
    return row.id;
  }
}
export { DocumentVersionRepository };
