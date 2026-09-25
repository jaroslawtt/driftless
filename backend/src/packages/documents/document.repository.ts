import { type DocumentContent } from "@shared/index";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { DocumentEntity } from "./document.entity";
import { documentModel } from "./document.model";
import { type DocumentSummaryObject } from "./libs/types/types";
import { type IRepository } from "~/libs/interfaces/interfaces";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

// Every read and write is scoped by owner as well as by id: a query can never
// reach someone else's document (ADR-0007, decision 6).
type OwnedDocument = {
  id: string;
  ownerId: string;
};

type UpdateParameters = OwnedDocument & {
  content: DocumentContent;
  excerpt: string;
  title: string;
  // The version the caller's copy started from.
  version: number;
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

  public async findOwned({
    id,
    ownerId,
  }: OwnedDocument): Promise<DocumentEntity | null> {
    const [row] = await this.client
      .select()
      .from(documentModel)
      .where(and(eq(documentModel.id, id), eq(documentModel.ownerId, ownerId)))
      .limit(1);

    return row ? DocumentEntity.initialize(row) : null;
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
    {
      limit,
      offset,
      ownerId,
    }: {
      limit: number;
      offset: number;
      ownerId: string;
    },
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

  // The stored version, or null when the caller owns no such document.
  public async findOwnedVersion({
    id,
    ownerId,
  }: OwnedDocument): Promise<null | number> {
    const [row] = await this.client
      .select({ version: documentModel.version })
      .from(documentModel)
      .where(and(eq(documentModel.id, id), eq(documentModel.ownerId, ownerId)))
      .limit(1);

    return row?.version ?? null;
  }

  // One conditional UPDATE: the version check and the write are the same
  // statement, so two saves from one version cannot both pass (the second
  // waits for the first's row lock, then sees the raised version and matches
  // nothing). Returns null when no row matched: a missing or foreign id, or a
  // stale version; the caller tells them apart.
  public async updateIfVersion({
    content,
    excerpt,
    id,
    ownerId,
    title,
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
          eq(documentModel.ownerId, ownerId),
          eq(documentModel.version, version),
        ),
      )
      .returning();

    return row ? DocumentEntity.initialize(row) : null;
  }
}

export { DocumentRepository };
